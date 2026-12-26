//! The private channel between the agent process and the wallet service, version 1.
//!
//! The other end is TypeScript, in `wallet/src/ipc/`. Both must accept and refuse the same messages. Nothing here knows
//! Tauri, a store or a key: the service and the check of the peer are given from outside.

mod endpoint;
mod frames;
mod protocol;
mod server;
mod values;

pub use endpoint::{BindError, Endpoint, Listener, run};
pub use frames::{FrameError, MAX_FRAME_BYTES, encode_frame, read_frame};
pub use protocol::*;
pub use server::{Guard, PeerEvidence, WalletService, serve};
pub use values::*;
