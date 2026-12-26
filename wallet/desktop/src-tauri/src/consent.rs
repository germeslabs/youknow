//! The question to the owner about one payment or one forecast.
//!
//! A request waits in a [`ConsentDesk`]. The page of the main window announces the first one, and its button opens the
//! consent window. That window is drawn here, without a script: see `window.rs`. The page cannot answer.

mod page;
mod window;

pub use window::serve_page;
pub(crate) use window::{SCHEME, TauriScreen};

use crate::view::{Asker, PendingRequest};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;
use youknow_wallet_approval::{
    self as approval, Action, Gate, OwnerCheck, Prompt, Refusal, Request, SigningPermit, Summary,
};
use youknow_wallet_host::{Approvals, Client, Reply, Scope};
use youknow_wallet_ipc::ErrorCode;

/// How late the window may close after the deadline. A late answer is refused in any case.
const TICK: Duration = Duration::from_millis(250);

/// Counts the questions of this process. The id of a request comes from outside and could repeat, this cannot.
pub type Serial = u64;

/// The windows, as far as the desk needs them.
pub trait ConsentScreen: Send + Sync + 'static {
    /// The first request in the queue has changed.
    fn announce(&self, request: Option<PendingRequest>);
    /// Opens the consent window or brings it to the front.
    fn open(&self, serial: Serial);
    /// The question is over. There may be no window for it.
    fn close(&self, serial: Serial);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    Approve,
    Decline,
}

struct Question {
    serial: Serial,
    pending: PendingRequest,
    summary: Summary,
    /// Both are taken by the answer, so there is only one.
    prompt: Option<(Prompt, oneshot::Sender<Result<(), Refusal>>)>,
}

#[derive(Default)]
struct Queue {
    questions: VecDeque<Question>,
    last_serial: Serial,
    /// The one that the main window shows.
    announced: Option<Serial>,
}

struct Shared {
    gate: Gate,
    now: Box<dyn Fn() -> u64 + Send + Sync>,
    owner: Box<dyn OwnerCheck>,
    screen: Box<dyn ConsentScreen>,
    queue: Mutex<Queue>,
}

#[derive(Clone)]
pub struct ConsentDesk {
    shared: Arc<Shared>,
}

impl ConsentDesk {
    /// `now` gives the time in Unix seconds.
    pub fn new(
        now: impl Fn() -> u64 + Clone + Send + Sync + 'static,
        owner: Box<dyn OwnerCheck>,
        screen: Box<dyn ConsentScreen>,
    ) -> Self {
        Self {
            shared: Arc::new(Shared {
                gate: Gate::new(now.clone()),
                now: Box::new(now),
                owner,
                screen,
                queue: Mutex::default(),
            }),
        }
    }

    /// The right to one signature, for `Cdp::open`. `request` is the whole request once more. It has to equal the approved
    /// one, and the approval is used up, also by a wrong one.
    pub fn permit(&self, request: &Value) -> Result<SigningPermit, ErrorCode> {
        self.shared.gate.take(&parse(request)?).map_err(error_code)
    }

    /// Waits for the owner and returns when the approval ends, in Unix seconds. When the caller stops waiting, the request
    /// is withdrawn.
    async fn ask(&self, request: Request) -> Result<u64, Refusal> {
        let (mut turn, answer) = self.enqueue(request)?;
        let outcome = tokio::select! {
            // First, so that a withdrawal wins over an answer that came at the same time.
            biased;
            () = turn.cancelled.cancelled() => Err(Refusal::Cancelled),
            () = self.wait_until_after(turn.deadline) => Err(Refusal::ConsentExpired),
            answer = answer => answer.unwrap_or(Err(Refusal::Cancelled)),
        };
        turn.is_approved = outcome.is_ok();
        outcome.map(|()| turn.deadline)
    }

    fn enqueue(
        &self,
        request: Request,
    ) -> Result<(Turn, oneshot::Receiver<Result<(), Refusal>>), Refusal> {
        let id = request.request_id.clone();
        let prompt = self.shared.gate.ask(request.clone())?;
        let summary = prompt.summary().clone();
        let deadline = summary.deadline;
        let cancelled = prompt.cancelled().clone();
        let pending = pending_request(&request, deadline).ok_or(Refusal::InvalidRequest)?;
        let (sender, answer) = oneshot::channel();
        let mut queue = self.shared.lock();
        queue.last_serial += 1;
        let serial = queue.last_serial;
        queue.questions.push_back(Question {
            serial,
            pending,
            summary,
            prompt: Some((prompt, sender)),
        });
        self.shared.announce(&mut queue);
        drop(queue);
        let turn = Turn {
            shared: self.shared.clone(),
            serial,
            id,
            deadline,
            cancelled,
            is_approved: false,
        };
        Ok((turn, answer))
    }

    /// Looks at the clock again and again: the computer can sleep meanwhile, and a long timer would not notice.
    async fn wait_until_after(&self, deadline: u64) {
        while (self.shared.now)() <= deadline {
            tokio::time::sleep(TICK).await;
        }
    }

    /// The owner wants to see this request. Only the announced one can be opened.
    pub fn review(&self, id: &youknow_wallet_ipc::RequestId) -> bool {
        let serial = {
            let queue = self.shared.lock();
            let first = queue.questions.front();
            first
                .filter(|question| question.pending.id() == id)
                .map(|question| question.serial)
        };
        if let Some(serial) = serial {
            self.shared.screen.open(serial);
        }
        serial.is_some()
    }

    /// What the window of this question shows, and the seconds that are left. `None` when the question is over.
    pub fn shown(&self, serial: Serial) -> Option<(Summary, u64)> {
        let queue = self.shared.lock();
        let question = queue
            .questions
            .iter()
            .find(|question| question.serial == serial)?;
        let left = question
            .summary
            .deadline
            .saturating_sub((self.shared.now)());
        Some((question.summary.clone(), left))
    }

    /// The owner has answered in the window of this question. Blocks while the system checks the owner, so do not call it on
    /// the thread of the windows. A second answer changes nothing.
    pub fn decide(&self, serial: Serial, decision: Decision) {
        let taken = {
            let mut queue = self.shared.lock();
            let mut questions = queue.questions.iter_mut();
            questions
                .find(|question| question.serial == serial)
                .and_then(|question| question.prompt.take())
        };
        let Some((prompt, answer)) = taken else {
            return;
        };
        let outcome = match decision {
            Decision::Approve => prompt.approve(&*self.shared.owner),
            Decision::Decline => Err(prompt.decline()),
        };
        // Nobody waits any more when the time is over, and then the request is withdrawn.
        let _ = answer.send(outcome);
    }
}

impl Approvals for ConsentDesk {
    fn request(&self, request: Value) -> Reply<'_, u64> {
        Box::pin(async move { self.ask(parse(&request)?).await.map_err(error_code) })
    }
    fn withdraw(&self, scope: Scope) {
        let gate = &self.shared.gate;
        match scope {
            Scope::Request { request_id } => {
                if let Ok(id) = request_id.as_str().to_owned().try_into() {
                    gate.cancel(&id);
                }
            }
            Scope::Connection { connection_id } => gate.disconnect(connection_id.as_str()),
            Scope::Profile { profile_id } => gate.invalidate_profile(profile_id.as_str()),
            Scope::All {} => gate.invalidate_all(),
        }
    }
}

fn parse(request: &Value) -> Result<Request, ErrorCode> {
    Request::deserialize(request).map_err(|_| ErrorCode::InvalidRequest)
}

fn error_code(refusal: Refusal) -> ErrorCode {
    match refusal {
        Refusal::InvalidRequest => ErrorCode::InvalidRequest,
        Refusal::OrderMismatch => ErrorCode::OrderMismatch,
        Refusal::ConsentDeclined => ErrorCode::ConsentDeclined,
        Refusal::ConsentExpired => ErrorCode::ConsentExpired,
        Refusal::WalletLocked => ErrorCode::WalletLocked,
        Refusal::IsolationUnverified => ErrorCode::IsolationUnverified,
        Refusal::RateLimited => ErrorCode::RateLimited,
        Refusal::Cancelled => ErrorCode::Cancelled,
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Queue> {
        self.queue.lock().unwrap_or_else(PoisonError::into_inner)
    }
    /// Under the lock, so that two changes are announced in their order.
    fn announce(&self, queue: &mut Queue) {
        let first = queue.questions.front();
        let serial = first.map(|question| question.serial);
        if serial != queue.announced {
            self.screen
                .announce(first.map(|question| question.pending.clone()));
            queue.announced = serial;
        }
    }
}

/// The place of one question. Whatever ends the waiting also removes it, closes its window and shows the next one.
struct Turn {
    shared: Arc<Shared>,
    serial: Serial,
    id: approval::RequestId,
    deadline: u64,
    cancelled: CancellationToken,
    is_approved: bool,
}

impl Drop for Turn {
    fn drop(&mut self) {
        let removed = {
            let mut queue = self.shared.lock();
            let index = queue
                .questions
                .iter()
                .position(|question| question.serial == self.serial);
            let removed = index.and_then(|index| queue.questions.remove(index));
            self.shared.announce(&mut queue);
            removed
        };
        // A withdrawn request can already have a successor with the same id, which has to stay.
        if !self.is_approved && !self.cancelled.is_cancelled() {
            self.shared.gate.cancel(&self.id);
        }
        // After the lock: it can hold the prompt, which takes the lock of the gate.
        drop(removed);
        self.shared.screen.close(self.serial);
    }
}

/// What the page may know about it.
fn pending_request(request: &Request, deadline: u64) -> Option<PendingRequest> {
    let request_id = request.request_id.as_str().to_owned().try_into().ok()?;
    let asked_by = Asker {
        client: Some(match request.caller.client {
            approval::Client::Codex => Client::Codex,
            approval::Client::ClaudeCode => Client::ClaudeCode,
        }),
    };
    let deadline = deadline.try_into().ok()?;
    let reference = |entry: &approval::Reference| {
        format!("{}/{}/{}", entry.chain_id, entry.market, entry.id)
            .try_into()
            .ok()
    };
    Some(match &request.action {
        Action::Pay(payment) => PendingRequest::Pay {
            request_id,
            asked_by,
            entry: reference(&payment.entry)?,
            seller: payment.seller.to_string().try_into().ok()?,
            price: payment.authorization.value.to_string().try_into().ok()?,
            deadline,
        },
        Action::Open(opening) => PendingRequest::Open {
            request_id,
            asked_by,
            entry: reference(&opening.entry)?,
            deadline,
        },
    })
}
