//! Purchase journal of the wallet service.
//!
//! It makes sure that two agents, a crash or a lost response cannot cause a second payment for the same buyer and
//! entry. It holds public data only: no function takes a signature, a credential or a forecast.
//!
//! The order of calls is `reserve`, `record_checked`, `request_consent`, `begin_submission`. Only the
//! last one returns a [`SubmissionPermit`], after the uncertain state is on disk. The code that sends a signature must
//! ask for a permit.

mod error;
mod journal;
mod reconcile;
mod schema;
mod session;
mod types;

pub use error::{Error, Result};
pub use journal::{
    CheckedOrder, Journal, OpenOptions, Resend, Reservation, Status, StopReason, SubmissionPermit,
    Upstream,
};
pub use reconcile::{
    Authorization, ChainEvidence, ConflictReason, Decision, NotChargedReason, PendingReason,
    Purchase, ReconcileRequest, decide,
};
pub use types::{Address, EntryRef, Hash32, OperationId, OrderId, ProfileKey, State};
