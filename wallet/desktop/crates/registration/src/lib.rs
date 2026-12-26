//! Registers the local YouKnow server in the user settings of Codex and Claude Code.
//!
//! The order of a registration:
//!
//! 1. [`find`] says whether a client is there and where its settings are.
//! 2. [`Registrations::plan`] reads them and returns the exact change, or a [`Problem`]. Nothing is
//!    written yet. The window shows [`Plan::preview`] and what [`Plan::access`] says.
//! 3. [`Registrations::register`] writes the change after the owner agreed to it. Each client has its own plan, so one can fail
//!    while the other succeeds.
//! 4. [`Registrations`] keeps a [`Receipt`]. It is not secret, and it is what proves later that an entry is ours. When
//!    the owner deletes the wallet, the service asks the host for `remove_bindings`, which ends there too.
//!
//! [`ClientSettings`] does all of this for the host: it is the `Registration` that the window and the service use.
//!
//! The settings of a client can hold keys of other servers. Nothing here returns, prints or logs them: a finding names
//! the server and its place, never its command, arguments or variables. Those names and places are for the window of the
//! owner, not for the agent.

mod claude;
mod client;
mod codex;
mod entry;
mod file;
mod launch;
mod plan;
mod problem;
mod registrations;
mod window;

pub use client::{Client, Installation, Locations, Version, find};
pub use entry::{Place, Scope};
pub use launch::{Launch, SERVER_NAME};
pub use plan::{Access, Change, Plan, Receipt, plan_registration, plan_removal};
pub use problem::Problem;
pub use registrations::Registrations;
pub use window::ClientSettings;
