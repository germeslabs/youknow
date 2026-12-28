//! The Linux side of the wallet: where the credentials are, and what the system says about the owner.
//!
//! - [`SecretServiceStore`] keeps named values in the default keyring of GNOME Keyring for `youknow_wallet_import::vault`.
//! - [`Host`] checks the desktop session and asks polkit to verify the owner.
//!
//! **This is not enough to sign.** Every program of the same user can read an unlocked keyring, see
//! `docs/specs/wallet/w08-linux.md`. That is why [`Readiness`] has no value that allows a payment.
#![cfg(target_os = "linux")]

mod backend;
mod host;
mod presence;
mod store;
#[cfg(test)]
#[path = "../tests/support/mod.rs"]
mod support;

pub use host::{Host, PeerSession, Readiness, ReadsOnlyReason, SessionProblem};
pub use presence::{OwnerPresence, PresenceError, StalePresence};
pub use store::SecretServiceStore;
