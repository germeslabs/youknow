use serde::{Deserialize, Serialize};
use youknow_wallet_ipc::{Address, Checks, PositiveUsdc, ProfileState, Reference, RequestId, Usdc};

/// Everything the page of the window gets to know. `desktop/src/view.ts` reads it, and `desktop/fixtures/views.json`
/// keeps both sides equal. It has no place for a key, a file name or a signature.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct View {
    /// Grows with every change. The page ignores an older one that arrives late.
    pub revision: u32,
    /// Of the profile. A button sends back the one that it was drawn for.
    pub generation: u32,
    pub state: ProfileState,
    pub chain_id: u32,
    pub address: Option<Address>,
    pub balance: Option<Usdc>,
    pub max_price: Option<Usdc>,
    pub markets: Vec<Address>,
    pub checks: Checks,
    /// The agent that has called `setup_wallet`.
    pub setup_asked_by: Option<Asker>,
    /// What waits for the owner. The page only shows it: the decision is made in a prompt of the system.
    pub request: Option<PendingRequest>,
    pub is_simulated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Asker {
    /// `None` until the system can prove which program it is: W06, W07 and W08.
    pub client: Option<Client>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Client {
    Codex,
    ClaudeCode,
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
        seller: Address,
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

/// Base Sepolia, the only network of the first release.
pub const CHAIN_ID: u32 = 84_532;

impl View {
    pub fn unconfigured(generation: u32) -> Self {
        Self {
            revision: 0,
            generation,
            state: ProfileState::Unconfigured,
            chain_id: CHAIN_ID,
            address: None,
            balance: None,
            max_price: None,
            markets: Vec::new(),
            checks: Checks::default(),
            setup_asked_by: None,
            request: None,
            is_simulated: false,
        }
    }
}

/// The answer to a button of the page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    /// A prompt of the system is open, and the owner goes on there.
    Started,
    /// This build has no such prompt.
    Unavailable,
    /// The page showed something that is no longer true.
    Stale,
}
