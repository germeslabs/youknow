//! The native side of the wallet service.
//!
//! The service is TypeScript, `wallet/src/wallet/service/`, and has all the rules of the wallet. This crate starts it on
//! the packaged Node, brings the agents to it and does for it what only native code may do. Messages of the agents pass
//! through unread. Credentials never do: no answer to the service has a place for one.

mod agents;
mod channel;
mod credential;
mod native;
mod operations;
mod process;
#[cfg(test)]
mod tests;

pub use channel::Service;
pub use native::{
    Approvals, Cdp, Change, Client, Credentials, FoundClient, Native, NoApprovals, NoCdp,
    NoCredentials, NoRegistration, Offer, Place, Platform, Readiness, Registration,
    RegistrationProblem, Removal, Reply, Unproven, Unready, Window,
};
pub use operations::{
    CdpId, CdpPurpose, CredentialState, InvalidateReason, ProfileKey, Scope, ServiceRequest,
    StoredProfile, WindowAction, WindowView,
};
pub use process::Launch;

use std::sync::Arc;
use youknow_wallet_ipc::Listener;

/// Runs the service and serves the agents until the future is dropped.
pub async fn run(launch: Launch, listener: Listener, service: Arc<Service>) {
    tokio::join!(
        process::supervise(&launch, &service),
        agents::listen(listener, &service)
    );
}
