//! Registers the local YouKnow server in the user settings of Codex and Claude Code.
//!
//! The order of a registration:
//!
//! 1. [`find`] says whether a client is there and where its settings are.
//! 2. [`plan_registration`] or [`plan_removal`] reads them and returns the exact change, or a [`Problem`]. Nothing is
//!    written yet. The window shows [`Plan::preview`] and what [`Plan::access`] says.
//! 3. [`Plan::apply`] writes the change after the owner agreed to it. Each client has its own plan, so one can fail
//!    while the other succeeds.
//! 4. The caller keeps the [`Receipt`]. It is not secret, and it is what proves later that an entry is ours.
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

pub use client::{Client, Installation, Locations, Version, find};
pub use entry::{Place, Scope};
pub use launch::{Launch, SERVER_NAME};
pub use plan::{Access, Change, Plan, Receipt, plan_registration, plan_removal};
pub use problem::Problem;
