//! What both private channels of the wallet share: frames, values and the place where agents connect.
//!
//! The other ends are TypeScript, in `wallet/src/ipc/`. Nothing here knows Tauri, a store, a key or a message.

mod endpoint;
mod frames;
mod shared;
mod values;

pub use endpoint::{BindError, Endpoint, Listener, Peer};
pub use frames::{FrameError, MAX_AGENT_FRAME, MAX_HOST_FRAME, encode_frame, read_frame};
pub use shared::*;
pub use values::*;
