use serde::{Deserialize, Serialize};
use youknow_wallet_host::Client;
use youknow_wallet_ipc::{
    Address, Checks, ErrorCode, PositiveUsdc, ProfileState, Reference, RequestId, Usdc,
};

/// Everything the page of the window gets to know, the twin of `wallet/src/contracts/public/view.ts`. The wallet service
/// writes it, and `desktop/fixtures/views.json` keeps both sides equal. It has no place for a key, a file name or a signature.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct View {
    /// Of the profile, 0 before there is one. A button sends back the one that it was drawn for.
    pub generation: u32,
    pub state: ProfileState,
    pub chain_id: u32,
    pub address: Option<Address>,
    /// The owner chooses one of them while the state is `choosing_address`.
    pub accounts: Vec<Account>,
    pub balance: Option<Usdc>,
    pub max_price: Option<Usdc>,
    pub markets: Vec<Address>,
    pub checks: Checks,
    /// Why the last step did not work.
    pub problem: Option<ErrorCode>,
    /// What the last deletion could not remove.
    pub remaining: Option<Remaining>,
    /// The stored keys are of no use any more. The owner imports them again or deletes them.
    pub are_keys_damaged: bool,
    /// Keys of another import could not be deleted. The wallet does not use them, and `reconnect` tries again.
    pub has_old_keys: bool,
    /// Shown before a disconnect or a deletion, which cancel none of them. `None` when the journal cannot be read.
    pub unresolved: Option<Vec<Unresolved>>,
    /// The agent that has called `setup_wallet`.
    pub setup_asked_by: Option<Asker>,
    /// What waits for the owner. Set by `Screen::announce` and never by the service. The page only shows it: the decision is made in a prompt of the system.
    pub request: Option<PendingRequest>,
    pub is_simulated: bool,
}

/// A payment that can still be charged, or that a person has to look at.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Unresolved {
    pub entry: Reference,
    pub state: UnresolvedState,
    pub price: PositiveUsdc,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UnresolvedState {
    Submitted,
    Queued,
    Sent,
    PendingVerification,
    Conflict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Remaining {
    Credentials,
    /// The entry of the wallet in the settings of Codex or Claude Code.
    ClientEntry,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Asker {
    /// `None` until the system can prove which program it is: W06, W07 and W08.
    pub client: Option<Client>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Account {
    pub address: Address,
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum PendingRequest {
    Pay {
        request_id: RequestId,
        asked_by: Asker,
        entry: Reference,
        seller: Address,
        price: PositiveUsdc,
        /// Unix seconds.
        deadline: u32,
    },
    /// Free, but the forecast becomes visible to the agent.
    Open {
        request_id: RequestId,
        asked_by: Asker,
        entry: Reference,
        deadline: u32,
    },
}
impl PendingRequest {
    pub fn id(&self) -> &RequestId {
        match self {
            Self::Pay { request_id, .. } | Self::Open { request_id, .. } => request_id,
        }
    }
}

/// The answer to a button of the page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    /// The next view, or a prompt of the system, shows what comes of it.
    Started,
    /// Not now, or not in this build.
    Unavailable,
    /// The page showed something that is no longer true.
    Stale,
}
