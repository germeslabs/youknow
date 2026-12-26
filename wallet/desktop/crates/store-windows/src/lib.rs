//! What the wallet service needs from Windows.
//!
//! - [`WindowsStore`] keeps the credentials in the Credential Manager of the signed-in user.
//! - [`session`] knows whether that user is at an unlocked desktop. The Credential Manager itself never locks.
//! - [`owner`] asks Windows Hello for the owner, for one request.
//!
//! The Credential Manager does not separate applications: every process of the same user can read these credentials, and a
//! test proves it. The process that uses this crate therefore has to run under an account of its own before wallet actions
//! can be turned on, see `docs/specs/wallet/w07-windows.md`.
#![cfg(windows)]

pub mod owner;
pub mod session;
mod store;

pub use store::WindowsStore;
