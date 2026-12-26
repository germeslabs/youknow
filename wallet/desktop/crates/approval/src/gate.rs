use crate::{
    request::{Action, Request, SignCall},
    summary::Summary,
    values::RequestId,
};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};
use thiserror::Error;
use tokio_util::sync::CancellationToken;

/// No decision stays usable for longer, whatever deadline was asked for.
const MAX_SECONDS: u64 = 300;

/// Questions that wait for the owner. The second limit keeps one agent from taking the places of the others.
const MAX_WAITING: usize = 16;
const MAX_WAITING_OF_ONE_AGENT: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum Refusal {
    #[error("the request is not valid")]
    InvalidRequest,
    #[error("the order differs from the approved one")]
    OrderMismatch,
    #[error("the owner declined")]
    ConsentDeclined,
    #[error("the time for the decision is over")]
    ConsentExpired,
    #[error("the desktop or the credential store is locked")]
    WalletLocked,
    #[error("the presence of the owner cannot be verified here")]
    IsolationUnverified,
    #[error("too many requests wait for the owner")]
    RateLimited,
    #[error("the approval does not exist, is used up or was withdrawn")]
    Cancelled,
}

impl Refusal {
    /// The code of `wallet/src/contracts/public/errors.ts`.
    pub fn code(self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::OrderMismatch => "order_mismatch",
            Self::ConsentDeclined => "consent_declined",
            Self::ConsentExpired => "consent_expired",
            Self::WalletLocked => "wallet_locked",
            Self::IsolationUnverified => "isolation_unverified",
            Self::RateLimited => "rate_limited",
            Self::Cancelled => "cancelled",
        }
    }
}

/// What the system asks the owner. Its dialog has room for one line, the window behind it shows the rest.
#[derive(Debug, Clone)]
pub struct OwnerQuestion {
    pub request_id: RequestId,
    pub generation: u32,
    /// Such as `pay 0.05 USDC for forecast 7`. It goes on after the name of the app: "YouKnow Wallet wants to".
    pub text: String,
    /// Unix seconds.
    pub deadline: u64,
    /// Fires when the request is withdrawn. The dialog closes then, and also at the deadline.
    pub cancelled: CancellationToken,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OwnerRefusal {
    Declined,
    Expired,
    Cancelled,
    /// The desktop or the credential store is locked.
    Locked,
    /// The system cannot tell the owner from a program.
    Unverified,
}

impl From<OwnerRefusal> for Refusal {
    fn from(refusal: OwnerRefusal) -> Self {
        match refusal {
            OwnerRefusal::Declined => Self::ConsentDeclined,
            OwnerRefusal::Expired => Self::ConsentExpired,
            OwnerRefusal::Cancelled => Self::Cancelled,
            OwnerRefusal::Locked => Self::WalletLocked,
            OwnerRefusal::Unverified => Self::IsolationUnverified,
        }
    }
}

/// The check by the operating system that the owner is at the computer, such as Touch ID or Windows Hello. It blocks
/// while it waits, so it never runs on the thread of the windows. An earlier success does not count.
pub trait OwnerCheck: Send + Sync {
    fn verify(&self, question: &OwnerQuestion) -> Result<(), OwnerRefusal>;
}

/// The only check until W06, W07 and W08 have a proven one: nothing can be approved.
pub struct NoOwnerCheck;

impl OwnerCheck for NoOwnerCheck {
    fn verify(&self, _: &OwnerQuestion) -> Result<(), OwnerRefusal> {
        Err(OwnerRefusal::Unverified)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Stage {
    Asked,
    Approved,
    Signing,
}

struct Record {
    /// Tells two records with the same request id apart.
    serial: u64,
    request: Request,
    deadline: u64,
    stage: Stage,
    cancelled: CancellationToken,
}

#[derive(Default)]
struct Records {
    by_id: HashMap<RequestId, Record>,
    last_serial: u64,
}

struct Shared {
    records: Mutex<Records>,
    now: Box<dyn Fn() -> u64 + Send + Sync>,
}

/// Holds every open decision of this installation. Clones share them.
#[derive(Clone)]
pub struct Gate {
    shared: Arc<Shared>,
}

/// The place of one record. Dropping it removes the record.
struct Ticket {
    shared: Arc<Shared>,
    id: RequestId,
    serial: u64,
    deadline: u64,
    cancelled: CancellationToken,
    /// The record stays without the ticket and waits for `take`.
    is_left: bool,
}

impl Gate {
    /// `now` gives the time in Unix seconds.
    pub fn new(now: impl Fn() -> u64 + Send + Sync + 'static) -> Self {
        Self {
            shared: Arc::new(Shared {
                records: Mutex::default(),
                now: Box::new(now),
            }),
        }
    }

    /// Opens one question to the owner. The window may show several, each with its own [`Prompt`].
    pub fn ask(&self, request: Request) -> Result<Prompt, Refusal> {
        if !request.is_presentable() {
            return Err(Refusal::InvalidRequest);
        }
        let now = self.shared.now();
        if now > request.deadline {
            return Err(Refusal::ConsentExpired);
        }
        let deadline = request.deadline.min(now.saturating_add(MAX_SECONDS));
        let summary = Summary::new(&request, deadline);
        let generation = request.caller.profile.generation;
        let id = request.request_id.clone();
        let cancelled = CancellationToken::new();

        let mut records = self.shared.lock();
        // An approval that nobody came for. Prompts and permits remove themselves.
        records
            .by_id
            .retain(|_, record| record.stage != Stage::Approved || now <= record.deadline);
        if records.by_id.contains_key(&id) {
            return Err(Refusal::InvalidRequest);
        }
        let waiting = || {
            let records = records.by_id.values();
            records.filter(|record| record.stage == Stage::Asked)
        };
        let agent = &request.caller.connection_id;
        let of_this_agent = waiting().filter(|one| one.request.caller.connection_id == *agent);
        if waiting().count() >= MAX_WAITING || of_this_agent.count() >= MAX_WAITING_OF_ONE_AGENT {
            return Err(Refusal::RateLimited);
        }
        records.last_serial += 1;
        let serial = records.last_serial;
        records.by_id.insert(
            id.clone(),
            Record {
                serial,
                request,
                deadline,
                stage: Stage::Asked,
                cancelled: cancelled.clone(),
            },
        );
        drop(records);
        let ticket = Ticket {
            shared: self.shared.clone(),
            id,
            serial,
            deadline,
            cancelled,
            is_left: false,
        };
        Ok(Prompt {
            ticket,
            summary,
            generation,
        })
    }

    /// Uses the approval up. `request` is the whole request, made again after everything was checked again. Any difference
    /// refuses, and the approval is gone also then.
    pub fn take(&self, request: &Request) -> Result<SigningPermit, Refusal> {
        let now = self.shared.now();
        let mut records = self.shared.lock();
        // One that is still asked about or is already being signed goes on: this attempt has no part in it.
        let Some(record) = records
            .by_id
            .get_mut(&request.request_id)
            .filter(|record| record.stage == Stage::Approved)
        else {
            return Err(Refusal::Cancelled);
        };
        let ticket = Ticket {
            shared: self.shared.clone(),
            id: request.request_id.clone(),
            serial: record.serial,
            deadline: record.deadline,
            cancelled: record.cancelled.clone(),
            is_left: false,
        };
        record.stage = Stage::Signing;
        let outcome = compare(&record.request, request).and_then(|()| {
            if now <= record.deadline {
                Ok(record.request.action.sign_call())
            } else {
                Err(Refusal::ConsentExpired)
            }
        });
        // Before `ticket` can be dropped, which takes the same lock.
        drop(records);
        outcome.map(|call| SigningPermit {
            ticket,
            call,
            is_claimed: false,
        })
    }

    /// The agent or the service stopped this request.
    pub fn cancel(&self, id: &RequestId) {
        self.withdraw(|request| request.request_id == *id);
    }

    /// The agent is gone.
    pub fn disconnect(&self, connection_id: &str) {
        self.withdraw(|request| request.caller.connection_id == connection_id);
    }

    /// The profile got another generation, address or policy, or was switched off.
    pub fn invalidate_profile(&self, profile_id: &str) {
        self.withdraw(|request| request.caller.profile.profile_id == profile_id);
    }

    /// The credential store was locked, or the user of the system changed.
    pub fn invalidate_all(&self) {
        self.withdraw(|_| true);
    }

    fn withdraw(&self, concerns: impl Fn(&Request) -> bool) {
        let mut withdrawn = Vec::new();
        self.shared.lock().by_id.retain(|_, record| {
            let is_concerned = concerns(&record.request);
            if is_concerned {
                withdrawn.push(record.cancelled.clone());
            }
            !is_concerned
        });
        // Without the lock: this wakes whoever waits. The records are gone already, so nothing can use them.
        for token in withdrawn {
            token.cancel();
        }
    }
}

fn compare(approved: &Request, now: &Request) -> Result<(), Refusal> {
    if approved == now {
        return Ok(());
    }
    let is_same_but_action = Request {
        action: approved.action.clone(),
        ..now.clone()
    } == *approved;
    let is_payment = matches!(approved.action, Action::Pay(_));
    Err(if is_same_but_action && is_payment {
        Refusal::OrderMismatch
    } else {
        Refusal::Cancelled
    })
}

impl Shared {
    fn now(&self) -> u64 {
        (self.now)()
    }
    fn lock(&self) -> MutexGuard<'_, Records> {
        // Every change under the lock is complete in itself, so a panic elsewhere leaves nothing half done.
        self.records.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Ticket {
    /// Whether the record is still there and in time. The caller keeps the lock while it acts on the answer.
    fn find<'a>(&self, records: &'a mut Records) -> Result<&'a mut Record, Refusal> {
        let record = records
            .by_id
            .get_mut(&self.id)
            .filter(|record| record.serial == self.serial)
            .ok_or(Refusal::Cancelled)?;
        if self.shared.now() > self.deadline {
            return Err(Refusal::ConsentExpired);
        }
        Ok(record)
    }
}

impl Drop for Ticket {
    fn drop(&mut self) {
        if self.is_left {
            return;
        }
        let mut records = self.shared.lock();
        let is_ours = |record: &Record| record.serial == self.serial;
        if records.by_id.get(&self.id).is_some_and(is_ours) {
            records.by_id.remove(&self.id);
        }
    }
}

/// One open question. It belongs to the native window and never leaves the desktop service: whoever holds it can answer.
/// Dropping it is no approval.
#[must_use]
pub struct Prompt {
    ticket: Ticket,
    summary: Summary,
    generation: u32,
}

impl Prompt {
    pub fn summary(&self) -> &Summary {
        &self.summary
    }

    /// Fires when the request is withdrawn. The window closes then, and also at `summary().deadline`.
    pub fn cancelled(&self) -> &CancellationToken {
        &self.ticket.cancelled
    }

    /// The owner agreed in the window. The check of the system can take a while, so time and request are looked at again.
    pub fn approve(mut self, owner: &dyn OwnerCheck) -> Result<(), Refusal> {
        self.ticket.find(&mut self.ticket.shared.lock())?;
        let answer = owner.verify(&OwnerQuestion {
            request_id: self.ticket.id.clone(),
            generation: self.generation,
            text: self.summary.sentence(),
            deadline: self.ticket.deadline,
            cancelled: self.ticket.cancelled.clone(),
        });
        {
            let mut records = self.ticket.shared.lock();
            let record = self.ticket.find(&mut records)?;
            answer?;
            record.stage = Stage::Approved;
        }
        self.ticket.is_left = true;
        Ok(())
    }

    /// The owner said no, or the time is over.
    pub fn decline(self) -> Refusal {
        match self.ticket.find(&mut self.ticket.shared.lock()) {
            Ok(_) => Refusal::ConsentDeclined,
            Err(refusal) => refusal,
        }
    }
}

/// The right to make one signature. It ends when it is dropped.
#[must_use]
pub struct SigningPermit {
    ticket: Ticket,
    call: SignCall,
    is_claimed: bool,
}

impl SigningPermit {
    /// The only call that the child process of Coinbase may get.
    pub fn call(&self) -> &SignCall {
        &self.call
    }

    /// Asks whether this call may go to the child process. Yes only once, and only for exactly [`Self::call`].
    pub fn claim(&mut self, tool: &str, arguments: &Value) -> Result<(), Refusal> {
        self.ticket.find(&mut self.ticket.shared.lock())?;
        if self.is_claimed || tool != self.call.tool || *arguments != self.call.arguments {
            return Err(Refusal::Cancelled);
        }
        self.is_claimed = true;
        Ok(())
    }

    /// Fires when the approval is withdrawn. Stop the child process then, and also at `deadline()`.
    pub fn cancelled(&self) -> &CancellationToken {
        &self.ticket.cancelled
    }

    pub fn deadline(&self) -> u64 {
        self.ticket.deadline
    }

    /// Hands the finished signature on, or drops it when it came too late or the approval was withdrawn meanwhile.
    pub fn release<Signature>(self, signature: Signature) -> Result<Signature, Refusal> {
        self.ticket.find(&mut self.ticket.shared.lock())?;
        Ok(signature)
    }
}
