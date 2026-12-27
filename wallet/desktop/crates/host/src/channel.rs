use crate::{
    credential::has_credential,
    native::{Client, Native, Readiness, Reply, Unready},
    operations::{
        Answer, CdpPurpose, HostRequest, Incoming, ProfileKey, Scope, ServiceRequest, WindowAction,
        read, write_answer, write_request,
    },
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncWrite, AsyncWriteExt},
    sync::{mpsc, oneshot, watch},
    time::timeout,
};
use tokio_util::sync::{CancellationToken, DropGuard};
use youknow_wallet_ipc::{
    Binding, ErrorCode, MAX_AGENT_FRAME, MAX_HOST_FRAME, Name, ProfileState, RequestId, WireError,
    encode_frame, read_frame,
};

/// The service answers at once and does the work later. One that is silent for so long hangs, and is started again.
const ANSWER_LIMIT: Duration = Duration::from_secs(20);
/// How long an agent waits for a service that is starting. Its own limit is longer.
const START_LIMIT: Duration = Duration::from_secs(10);
/// Frames that wait for the service, and for one agent.
const QUEUE: usize = 64;

/// The wallet service, over all its starts.
pub struct Service {
    installation_id: Name,
    pub(crate) native: Native,
    current: watch::Sender<Option<Arc<Channel>>>,
}

impl Service {
    pub fn new(installation_id: Name, native: Native) -> Self {
        Self {
            installation_id,
            native,
            current: watch::Sender::new(None),
        }
    }

    pub fn native(&self) -> &Native {
        &self.native
    }

    /// `None` while it is not running.
    pub(crate) fn channel(&self) -> Option<Arc<Channel>> {
        self.current.borrow().clone()
    }

    /// Waits a moment: an agent often comes together with the start of the app.
    pub(crate) async fn channel_soon(&self) -> Option<Arc<Channel>> {
        let mut current = self.current.subscribe();
        let started = current.wait_for(Option::is_some);
        timeout(START_LIMIT, started).await.ok()?.ok()?.clone()
    }

    /// For the buttons of the page and for the signals of the system. `service_unavailable` while it is not running.
    pub async fn ask(&self, request: ServiceRequest) -> Result<Option<ProfileState>, WireError> {
        match &request {
            // Void also when the service is slow or gone.
            ServiceRequest::Invalidate { profile_id, .. }
            | ServiceRequest::WindowAction {
                profile_id,
                action: WindowAction::Disconnect {} | WindowAction::Delete {},
                ..
            } => self.withdraw_profile(profile_id),
            _ => {}
        }
        let channel = self.channel().ok_or(ErrorCode::ServiceUnavailable)?;
        match channel.ask(request).await? {
            Answer::State(answer) => Ok(Some(answer.state)),
            Answer::Done(_) => Ok(None),
        }
    }

    /// Speaks with one start of the service until either side ends it.
    pub(crate) async fn talk(
        self: &Arc<Self>,
        mut incoming: impl AsyncRead + Unpin,
        outgoing: impl AsyncWrite + Unpin + Send + 'static,
    ) {
        let (frames, queue) = mpsc::channel(QUEUE);
        let closed = CancellationToken::new();
        tokio::spawn(send_frames(outgoing, queue, closed.clone().drop_guard()));
        let channel = Arc::new(Channel {
            binding: Binding::random(),
            frames,
            closed: closed.clone(),
            waiting: Mutex::default(),
            agents: Mutex::default(),
        });
        let start = async {
            let installation_id = self.installation_id.clone();
            let start = ServiceRequest::Start { installation_id };
            // Agents come only after the service has taken the binding.
            if channel.ask(start).await.is_ok() {
                self.current.send_replace(Some(Arc::clone(&channel)));
            }
        };
        let receive = async {
            loop {
                let message = tokio::select! {
                    () = closed.cancelled() => return,
                    message = read_frame(&mut incoming, MAX_HOST_FRAME) => message,
                };
                let message = message.ok().and_then(|m| read(m, &channel.binding));
                let Some(message) = message else { return };
                if self.receive(&channel, message).is_none() {
                    return;
                }
            }
        };
        tokio::pin!(receive);
        tokio::select! {
            () = &mut receive => {}
            () = start => receive.await,
        }

        self.current.send_replace(None);
        channel.end();
        self.native.approvals.withdraw(Scope::All {});
        self.native.cdp.close_all();
        self.native.window.service_lost();
    }

    /// `None` when the service does not keep to the protocol.
    fn receive(self: &Arc<Self>, channel: &Arc<Channel>, message: Incoming) -> Option<()> {
        let (id, op, request) = match message {
            Incoming::Answer { id, op, answer } => {
                let (expected, answered) = lock(&channel.waiting).remove(&id)?;
                // Nobody may wait any more, when the caller has gone.
                let _ = (expected == op).then_some(answered)?.send(answer);
                return Some(());
            }
            Incoming::Request { id, op, request } => (id, op, request),
        };
        // What has an order is done here. The rest may take its time.
        let done = match request {
            HostRequest::PublishView { view } => self.native.window.publish(view),
            HostRequest::ShowWindow { view } => {
                self.native.window.show(view);
                Ok(())
            }
            HostRequest::AgentSend {
                connection_id,
                message,
            } => channel.send_to_agent(&connection_id, &message),
            HostRequest::AgentClose { connection_id } => {
                // What is already in its queue still goes out.
                lock(&channel.agents).remove(&connection_id);
                Ok(())
            }
            HostRequest::WithdrawApprovals(scope) => {
                self.native.approvals.withdraw(scope);
                Ok(())
            }
            HostRequest::CloseCdp { cdp_id } => {
                self.native.cdp.close(&cdp_id);
                Ok(())
            }
            request => {
                let (service, channel) = (Arc::clone(self), Arc::clone(channel));
                tokio::spawn(async move {
                    let work = service.work(&channel, request);
                    let answer = tokio::select! {
                        () = channel.closed.cancelled() => return,
                        answer = work => answer.map_err(WireError::from),
                    };
                    channel.answer(&id, &op, answer).await;
                });
                return Some(());
            }
        };
        let answer = done.map(|()| json!({})).map_err(WireError::from);
        let channel = Arc::clone(channel);
        tokio::spawn(async move { channel.answer(&id, &op, answer).await });
        Some(())
    }

    /// Approvals belong to the credentials of their time. The second call is for one that was given during the work.
    async fn without_approvals<'a>(
        &self,
        profile_id: &Name,
        work: impl FnOnce() -> Reply<'a, ()>,
    ) -> Result<(), ErrorCode> {
        self.withdraw_profile(profile_id);
        let done = work().await;
        self.withdraw_profile(profile_id);
        done
    }
    fn withdraw_profile(&self, profile_id: &Name) {
        let profile_id = profile_id.clone();
        self.native
            .approvals
            .withdraw(Scope::Profile { profile_id });
    }

    /// Only for the credentials that are active now, whatever the service remembers.
    async fn check_profile(&self, request: &Value) -> Result<(), ErrorCode> {
        let profile: ProfileKey = serde_json::from_value(request["caller"]["profile"].clone())
            .map_err(|_| ErrorCode::Unbound)?;
        if profile.installation_id != self.installation_id {
            return Err(ErrorCode::Unbound);
        }
        let checked = match self.native.credentials.state(&profile.profile_id).await {
            Ok(state) if state.is_damaged => Err(ErrorCode::StorageUnavailable),
            Ok(state)
                if state
                    .active
                    .as_ref()
                    .is_some_and(|one| one.profile == profile) =>
            {
                Ok(())
            }
            Ok(_) => Err(ErrorCode::Unbound),
            Err(error) => Err(error),
        };
        if checked.is_err() {
            self.withdraw_profile(&profile.profile_id);
        }
        checked
    }

    async fn work(&self, channel: &Channel, request: HostRequest) -> Result<Value, ErrorCode> {
        let Native {
            platform,
            credentials,
            registration,
            approvals,
            cdp,
            ..
        } = &self.native;
        match request {
            HostRequest::Readiness { connection_id } => {
                let readiness = match channel.client(&connection_id) {
                    Some(client) => platform.readiness(client),
                    None => Readiness::ReadsOnly(Unready::UnprovenIsolation),
                };
                Ok(json!(readiness))
            }
            HostRequest::CredentialState { profile_id } => {
                Ok(json!(credentials.state(&profile_id).await?))
            }
            HostRequest::ImportCredentials { profile_id } => {
                let staged = credentials.import(&profile_id).await?;
                Ok(json!({ "staged": staged }))
            }
            HostRequest::CommitCredentials { profile, address } => {
                let work = || credentials.commit(&profile, &address);
                self.without_approvals(&profile.profile_id, work).await?;
                Ok(json!({}))
            }
            HostRequest::EraseCredentials { profile } => {
                let work = || credentials.erase(&profile);
                self.without_approvals(&profile.profile_id, work).await?;
                Ok(json!({}))
            }
            HostRequest::RemoveBindings { profile_id } => {
                registration.remove(&profile_id).await?;
                Ok(json!({}))
            }
            HostRequest::RequestApproval(request) => {
                channel.check_caller(&request)?;
                let expires_at = approvals.request(request).await?;
                Ok(json!({ "expiresAt": expires_at }))
            }
            HostRequest::OpenCdp(purpose) => {
                if let CdpPurpose::Sign { request } = &purpose {
                    channel.check_caller(request)?;
                    self.check_profile(request).await?;
                }
                Ok(json!({ "cdpId": cdp.open(purpose).await? }))
            }
            HostRequest::CdpExchange { cdp_id, message } => {
                let answer = cdp.exchange(&cdp_id, message).await;
                let is_safe =
                    matches!(&answer, Ok(message) if message.as_ref().is_none_or(is_safe));
                if !is_safe {
                    cdp.close(&cdp_id);
                }
                match answer? {
                    _ if !is_safe => Err(ErrorCode::ProviderUnavailable),
                    message => Ok(json!({ "message": message })),
                }
            }
            // Answered in `receive`.
            _ => Err(ErrorCode::Internal),
        }
    }
}

fn is_safe(message: &Value) -> bool {
    message["jsonrpc"] == "2.0" && !has_credential(message)
}

type Answered = oneshot::Sender<Result<Answer, WireError>>;

/// One start of the service.
pub struct Channel {
    binding: Binding,
    frames: mpsc::Sender<Vec<u8>>,
    pub(crate) closed: CancellationToken,
    waiting: Mutex<HashMap<RequestId, (String, Answered)>>,
    agents: Mutex<HashMap<Name, Agent>>,
}
struct Agent {
    client: Option<Client>,
    frames: mpsc::Sender<Vec<u8>>,
}

impl Channel {
    pub(crate) async fn ask(&self, request: ServiceRequest) -> Result<Answer, WireError> {
        let id = RequestId::random();
        let message = write_request(&id, &self.binding, &request);
        let op = message["op"].as_str().unwrap_or_default().to_owned();
        let (answered, answer) = oneshot::channel();
        lock(&self.waiting).insert(id, (op, answered));
        let exchange = async {
            self.send(&message).await;
            answer.await
        };
        let answer = tokio::select! {
            biased;
            () = self.closed.cancelled() => return Err(ErrorCode::ServiceUnavailable.into()),
            answer = timeout(ANSWER_LIMIT, exchange) => answer,
        };
        answer.ok().and_then(Result::ok).unwrap_or_else(|| {
            self.closed.cancel();
            Err(ErrorCode::ServiceUnavailable.into())
        })
    }

    async fn answer(&self, id: &RequestId, op: &Value, answer: Result<Value, WireError>) {
        self.send(&write_answer(id, &self.binding, op, answer))
            .await;
    }

    async fn send(&self, message: &Value) {
        let sent = match encode_frame(message, MAX_HOST_FRAME) {
            Ok(frame) => self.frames.send(frame).await.is_ok(),
            Err(_) => false,
        };
        if !sent {
            self.closed.cancel();
        }
    }

    /// Gives the frames for this agent. They end when the service closes the connection.
    pub(crate) fn add_agent(&self, id: &Name, client: Option<Client>) -> mpsc::Receiver<Vec<u8>> {
        let (frames, queue) = mpsc::channel(QUEUE);
        lock(&self.agents).insert(id.clone(), Agent { client, frames });
        queue
    }
    pub(crate) fn remove_agent(&self, id: &Name) {
        lock(&self.agents).remove(id);
    }

    fn send_to_agent(
        &self,
        id: &Name,
        message: &serde_json::Map<String, Value>,
    ) -> Result<(), ErrorCode> {
        let mut agents = lock(&self.agents);
        // It has left. The service hears of it by itself.
        let agent = agents.get(id).ok_or(ErrorCode::NotFound)?;
        let frame =
            encode_frame(message, MAX_AGENT_FRAME).map_err(|_| ErrorCode::InvalidRequest)?;
        if agent.frames.try_send(frame).is_err() {
            // An agent that does not read must not hold our memory.
            agents.remove(id);
            return Err(ErrorCode::NotFound);
        }
        Ok(())
    }

    fn client(&self, id: &Name) -> Option<Option<Client>> {
        lock(&self.agents).get(id).map(|agent| agent.client)
    }

    /// The service repeats who asks. The host knows it better, and never takes the word for it.
    fn check_caller(&self, request: &Value) -> Result<(), ErrorCode> {
        let caller = &request["caller"];
        let id = serde_json::from_value(caller["connectionId"].clone()).ok();
        let client = id.and_then(|id: Name| self.client(&id)).flatten();
        match client {
            Some(client) if json!(client) == caller["client"] => Ok(()),
            _ => Err(ErrorCode::Unbound),
        }
    }

    fn end(&self) {
        self.closed.cancel();
        lock(&self.agents).clear();
        lock(&self.waiting).clear();
    }
}

/// Writes whole frames, one after another, until the queue ends. The guard then tells the reading side.
pub async fn send_frames(
    mut stream: impl AsyncWrite + Unpin,
    mut queue: mpsc::Receiver<Vec<u8>>,
    _ended: DropGuard,
) {
    const SEND_LIMIT: Duration = Duration::from_secs(5);
    while let Some(frame) = queue.recv().await {
        let sent = timeout(SEND_LIMIT, async {
            stream.write_all(&frame).await?;
            stream.flush().await
        });
        if !matches!(sent.await, Ok(Ok(()))) {
            return;
        }
    }
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}
