use crate::{
    frames::{encode_frame, read_frame},
    protocol::{
        Answer, Body, BuyForecast, Call, CancelOutcome, ErrorCode, GetPurchaseStatus, Head, Hello,
        IPC_VERSION, OpenForecast, Opening, Purchase, PurchaseStatus, Request, Response,
        SetupState, Wallet, WireError,
    },
    values::{RequestId, Session},
};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncWrite, AsyncWriteExt},
    time::timeout,
};
use tokio_util::sync::CancellationToken;

/// Each id is remembered to refuse a repeated one.
const MAX_REQUESTS: usize = 10_000;
const MAX_RUNNING: usize = 32;
/// A connection that does not say who it is must not stay.
const HELLO_LIMIT: Duration = Duration::from_secs(5);
const SEND_LIMIT: Duration = Duration::from_secs(5);

/// What the operating system says about the other end. A process cannot state it about itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PeerEvidence {
    /// macOS does not give it here.
    pub process_id: Option<u32>,
    pub executable: Option<PathBuf>,
}

/// Decides whether a process may use a profile. Each system gets its own: W06, W07 and W08.
pub trait Guard: Send + Sync + 'static {
    type Caller: Send + Sync + 'static;
    fn verify_peer(
        &self,
        peer: &PeerEvidence,
        hello: &Hello,
    ) -> impl Future<Output = Result<Self::Caller, WireError>> + Send;
}

/// What the service does for an agent. The caller comes from the guard, never from a message. The token fires when the
/// agent cancels or is gone.
pub trait WalletService: Send + Sync + 'static {
    type Caller: Send + Sync + 'static;

    fn generation(&self, caller: &Self::Caller) -> u32;
    /// Whether the profile is still the one that the caller was verified for.
    fn is_current(&self, caller: &Self::Caller) -> bool;

    fn setup_wallet(
        &self,
        caller: &Self::Caller,
        cancel: CancellationToken,
    ) -> impl Future<Output = Result<SetupState, WireError>> + Send;
    fn get_wallet(
        &self,
        caller: &Self::Caller,
        cancel: CancellationToken,
    ) -> impl Future<Output = Result<Wallet, WireError>> + Send;
    fn buy_forecast(
        &self,
        caller: &Self::Caller,
        input: BuyForecast,
        cancel: CancellationToken,
    ) -> impl Future<Output = Result<Purchase, WireError>> + Send;
    fn get_purchase_status(
        &self,
        caller: &Self::Caller,
        input: GetPurchaseStatus,
        cancel: CancellationToken,
    ) -> impl Future<Output = Result<PurchaseStatus, WireError>> + Send;
    fn open_forecast(
        &self,
        caller: &Self::Caller,
        input: OpenForecast,
        cancel: CancellationToken,
    ) -> impl Future<Output = Result<Opening, WireError>> + Send;
}

/// Serves one connection until it ends. Behaves as `wallet/tests/support/reference-service.ts`.
pub async fn serve<S, G>(
    mut incoming: impl AsyncRead + Unpin,
    outgoing: impl AsyncWrite + Unpin + Send + 'static,
    peer: PeerEvidence,
    guard: &G,
    service: Arc<S>,
) where
    S: WalletService,
    G: Guard<Caller = S::Caller>,
{
    let closed = CancellationToken::new();
    // Whatever way this function ends, the agent is gone, so nobody waits for a consent. A purchase that was handed over
    // goes on without the connection.
    let _guard = closed.clone().drop_guard();
    let out = Arc::new(Outgoing {
        stream: tokio::sync::Mutex::new(outgoing),
        closed: closed.clone(),
    });
    let running = Running::default();
    let mut seen = HashSet::new();
    let mut bound: Option<(Session, Arc<S::Caller>)> = None;
    let hello_until = tokio::time::Instant::now() + HELLO_LIMIT;

    loop {
        let message = tokio::select! {
            biased;
            () = closed.cancelled() => return,
            () = tokio::time::sleep_until(hello_until), if bound.is_none() => return,
            message = read_frame(&mut incoming) => message,
        };
        let Some((message, head)) = message
            .ok()
            .and_then(|message| Head::read(&message).map(|head| (message, head)))
        else {
            return;
        };
        if head.version != i64::try_from(IPC_VERSION).unwrap_or_default() {
            out.refuse(&head, ErrorCode::UnsupportedVersion).await;
            return;
        }
        if seen.len() >= MAX_REQUESTS || !seen.insert(head.id.clone()) {
            return;
        }
        let Some(request) = Request::read(message) else {
            out.refuse(&head, ErrorCode::InvalidRequest).await;
            continue;
        };
        match request.body {
            Body::Hello(hello) => {
                if bound.is_some() {
                    out.refuse(&head, ErrorCode::Unbound).await;
                    continue;
                }
                match guard.verify_peer(&peer, &hello).await {
                    Ok(caller) => {
                        let session = Session::random();
                        let generation = service.generation(&caller);
                        bound = Some((session.clone(), Arc::new(caller)));
                        out.send(
                            &head,
                            &Ok(Answer::Hello {
                                session,
                                generation,
                            }),
                        )
                        .await;
                    }
                    Err(error) => out.send(&head, &Err(error)).await,
                }
            }
            Body::Cancel(session, cancel) => {
                if !bound.as_ref().is_some_and(|(own, _)| *own == session) {
                    out.refuse(&head, ErrorCode::Unbound).await;
                    continue;
                }
                let outcome = if running.cancel(&cancel.request_id) {
                    CancelOutcome::Requested
                } else {
                    CancelOutcome::Unknown
                };
                out.send(&head, &Ok(Answer::Cancel { outcome })).await;
            }
            Body::Call(session, call) => {
                let caller = match &bound {
                    Some((own, caller)) if *own == session && service.is_current(caller) => {
                        Arc::clone(caller)
                    }
                    _ => {
                        out.refuse(&head, ErrorCode::Unbound).await;
                        continue;
                    }
                };
                let Some(cancel) = running.start(&head.id, &closed) else {
                    out.refuse(&head, ErrorCode::RateLimited).await;
                    continue;
                };
                let (service, out, running) =
                    (Arc::clone(&service), Arc::clone(&out), running.clone());
                tokio::spawn(async move {
                    // A task of its own turns a panic into a refusal.
                    let work = tokio::spawn(answer(service, caller, call, cancel));
                    let answer = work.await.unwrap_or(Err(ErrorCode::Internal.into()));
                    running.end(&head.id);
                    out.send(&head, &answer).await;
                });
            }
        }
    }
}

async fn answer<S: WalletService>(
    service: Arc<S>,
    caller: Arc<S::Caller>,
    call: Call,
    cancel: CancellationToken,
) -> Result<Answer, WireError> {
    // The operation is already in the journal, and without its number the agent could not ask about the payment.
    let must_answer = matches!(call, Call::BuyForecast(_));
    let answer = match call {
        Call::SetupWallet => service
            .setup_wallet(&caller, cancel)
            .await
            .map(Answer::SetupWallet),
        Call::GetWallet => service
            .get_wallet(&caller, cancel)
            .await
            .map(Answer::GetWallet),
        Call::BuyForecast(input) => service
            .buy_forecast(&caller, input, cancel)
            .await
            .map(Answer::BuyForecast),
        Call::GetPurchaseStatus(input) => service
            .get_purchase_status(&caller, input, cancel)
            .await
            .map(Answer::GetPurchaseStatus),
        Call::OpenForecast(input) => service
            .open_forecast(&caller, input, cancel)
            .await
            .map(Answer::OpenForecast),
    };
    // The profile changed meanwhile: this is an answer about another wallet.
    if !must_answer && !service.is_current(&caller) {
        return Err(ErrorCode::Unbound.into());
    }
    answer
}

struct Outgoing<W> {
    stream: tokio::sync::Mutex<W>,
    closed: CancellationToken,
}
impl<W: AsyncWrite + Unpin> Outgoing<W> {
    async fn refuse(&self, head: &Head, code: ErrorCode) {
        self.send(head, &Err(code.into())).await;
    }

    async fn send(&self, head: &Head, answer: &Result<Answer, WireError>) {
        let Ok(frame) = encode_frame(&Response::new(head, answer))
            .or_else(|_| encode_frame(&Response::new(head, &Err(ErrorCode::Internal.into()))))
        else {
            return self.closed.cancel();
        };
        // An agent that does not read must not hold our memory.
        let sent = timeout(SEND_LIMIT, async {
            let mut stream = self.stream.lock().await;
            stream.write_all(&frame).await?;
            stream.flush().await
        });
        if !matches!(sent.await, Ok(Ok(()))) {
            self.closed.cancel();
        }
    }
}

#[derive(Clone, Default)]
struct Running(Arc<Mutex<HashMap<RequestId, CancellationToken>>>);
impl Running {
    fn start(&self, id: &RequestId, closed: &CancellationToken) -> Option<CancellationToken> {
        let mut calls = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if calls.len() >= MAX_RUNNING {
            return None;
        }
        let cancel = closed.child_token();
        calls.insert(id.clone(), cancel.clone());
        Some(cancel)
    }
    fn cancel(&self, id: &RequestId) -> bool {
        let calls = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        calls.get(id).map(CancellationToken::cancel).is_some()
    }
    fn end(&self, id: &RequestId) {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(id);
    }
}
