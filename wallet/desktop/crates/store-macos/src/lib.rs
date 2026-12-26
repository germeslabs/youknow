//! The macOS side of the wallet. On other systems this crate is empty.
//!
//! - [`keychain`] keeps the credentials for `youknow_wallet_import::vault`.
//! - [`presence`] asks the owner to prove that they are at the computer, for one operation.
//! - [`peer`] checks which program is at the other end of a socket.
//!
//! None of them allows a signature. That needs the isolation results of W02 and the consent of W12.
#![cfg(target_os = "macos")]

pub mod keychain;
pub mod peer;
pub mod presence;
