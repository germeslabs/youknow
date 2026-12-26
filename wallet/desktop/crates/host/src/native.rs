use crate::operations::{CdpId, CdpPurpose, CredentialState, ProfileKey, Scope, WindowView};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::pin::Pin;
use youknow_wallet_ipc::{Address, ErrorCode, Name, Peer};

/// Only a code goes to the service. The text of an error could quote a file or a key.
pub type Reply<'a, T> = Pin<Box<dyn Future<Output = Result<T, ErrorCode>> + Send + 'a>>;

/// What only native code may do. Each part is a ticket of its own, and `No...` stands for a part that is not there yet.
pub struct Native {
    pub window: Box<dyn Window>,
    pub platform: Box<dyn Platform>,
    pub credentials: Box<dyn Credentials>,
    pub registration: Box<dyn Registration>,
    pub approvals: Box<dyn Approvals>,
    pub cdp: Box<dyn Cdp>,
}

pub trait Window: Send + Sync {
    /// Shows a new state on the page. `invalid_request` when it is not exactly a state that the page knows.
    fn publish(&self, view: Map<String, Value>) -> Result<(), ErrorCode>;
    fn show(&self, view: WindowView);
    /// The service has ended, and what the page shows may no longer be true. It is started again.
    fn service_lost(&self);
}

impl<W: Window> Window for std::sync::Arc<W> {
    fn publish(&self, view: Map<String, Value>) -> Result<(), ErrorCode> {
        (**self).publish(view)
    }
    fn show(&self, view: WindowView) {
        (**self).show(view);
    }
    fn service_lost(&self) {
        (**self).service_lost();
    }
}

/// Which program an agent runs in, as proven by the system: W06, W07 and W08.
pub trait Platform: Send + Sync {
    /// `None` when it is not proven. An error keeps the program out.
    fn identify(&self, peer: &Peer) -> Result<Option<Client>, ErrorCode>;
    /// Whether money may be used for this client on this computer.
    fn readiness(&self, client: Option<Client>) -> Readiness;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Client {
    Codex,
    ClaudeCode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "mode", content = "reason", rename_all = "snake_case")]
pub enum Readiness {
    Wallet,
    ReadsOnly(Unready),
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Unready {
    UnsupportedMode,
    UnprovenIsolation,
}

/// The channel has already refused other users. Any program of this user may ask for the setup and the state, and
/// nothing more.
pub struct Unproven;
impl Platform for Unproven {
    fn identify(&self, _: &Peer) -> Result<Option<Client>, ErrorCode> {
        Ok(None)
    }
    fn readiness(&self, _: Option<Client>) -> Readiness {
        Readiness::ReadsOnly(Unready::UnprovenIsolation)
    }
}

/// The key store and the import, W05. The service hears whether there is a wallet and never what is in it.
pub trait Credentials: Send + Sync {
    fn state<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, CredentialState>;
    /// Opens the file picker and keeps the set next to the active one. `cancelled` when the owner closes it.
    fn import<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, ProfileKey>;
    fn commit<'a>(&'a self, profile: &'a ProfileKey, address: &'a Address) -> Reply<'a, ()>;
    fn erase<'a>(&'a self, profile: &'a ProfileKey) -> Reply<'a, ()>;
}
pub struct NoCredentials;
impl Credentials for NoCredentials {
    fn state<'a>(&'a self, _: &'a Name) -> Reply<'a, CredentialState> {
        Box::pin(async { Ok(CredentialState::default()) })
    }
    fn import<'a>(&'a self, _: &'a Name) -> Reply<'a, ProfileKey> {
        refuse(ErrorCode::StorageUnavailable)
    }
    fn commit<'a>(&'a self, _: &'a ProfileKey, _: &'a Address) -> Reply<'a, ()> {
        refuse(ErrorCode::StorageUnavailable)
    }
    fn erase<'a>(&'a self, _: &'a ProfileKey) -> Reply<'a, ()> {
        refuse(ErrorCode::StorageUnavailable)
    }
}

/// Our entries in the settings of Codex and Claude Code, W17.
pub trait Registration: Send + Sync {
    /// Looks for the clients of this user and prepares the entry and its removal for each one that is there. It writes
    /// nothing.
    /// `launch_profile` is the value of `--profile` in the entry.
    fn find<'a>(
        &'a self,
        profile_id: &'a Name,
        launch_profile: &'a str,
    ) -> Reply<'a, Vec<FoundClient>>;
    /// Fine when there is none.
    fn remove<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, ()>;
}

pub struct FoundClient {
    pub client: Client,
    pub offer: Result<Offer, RegistrationProblem>,
    /// `None` when there is no entry that this app wrote. It does not depend on `offer`: an app that cannot connect a client
    /// any more can still disconnect it.
    pub removal: Option<Removal>,
}

/// One exact change of the settings of one client, for the owner to agree to.
pub struct Offer {
    /// The path of the settings file.
    pub settings: String,
    pub change: Change,
    /// The entry as it will be in the file. Never the rest of the file, which can hold keys.
    pub entry: String,
    /// Servers in the same settings that give the agent a Coinbase wallet past the checks of YouKnow.
    pub direct_wallets: Vec<Place>,
    /// Writes the change, and refuses if it would now be another one. It may block for some seconds.
    pub write: Box<dyn FnOnce() -> Result<(), RegistrationProblem> + Send>,
}

/// Takes our entry out of the settings of one client. The wallet, its keys and the other client stay as they are.
pub struct Removal {
    /// The path of the settings file.
    pub settings: String,
    /// The entry as the app wrote it.
    pub entry: String,
    /// Removes the entry, and refuses if somebody changed it since. It may block for some seconds.
    pub write: Box<dyn FnOnce() -> Result<(), RegistrationProblem> + Send>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Change {
    Add,
    /// Our own older entry is replaced.
    Update,
    /// The entry is already there.
    Nothing,
}

/// Where a server is registered. For the window of the owner only: names and paths are private.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Place {
    pub server: String,
    /// The folder of the one project that has it. `None` when it is there for all projects.
    pub project: Option<String>,
}

/// Why a client cannot be connected. For the window of the owner only.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RegistrationProblem {
    /// Follows a colon in a sentence, and never quotes the settings.
    pub reason: String,
    /// The entries that are in the way.
    pub places: Vec<Place>,
}

/// This build has registered nothing, so nothing is left. It cannot look for clients either, which is not the same as
/// finding none.
pub struct NoRegistration;
impl Registration for NoRegistration {
    fn find<'a>(&'a self, _: &'a Name, _: &'a str) -> Reply<'a, Vec<FoundClient>> {
        refuse(ErrorCode::Internal)
    }
    fn remove<'a>(&'a self, _: &'a Name) -> Reply<'a, ()> {
        Box::pin(async { Ok(()) })
    }
}

/// The consent of the owner, W12. The host has already checked that the caller in the request is an open connection of
/// that very client. Everything else in it is checked here.
pub trait Approvals: Send + Sync {
    /// Waits for the owner. The answer is the last second, in Unix time, in which the approval can be used.
    fn request(&self, request: Value) -> Reply<'_, u64>;
    /// Also called when an agent leaves and when the service ends.
    fn withdraw(&self, scope: Scope);
}
pub struct NoApprovals;
impl Approvals for NoApprovals {
    fn request(&self, _: Value) -> Reply<'_, u64> {
        refuse(ErrorCode::IsolationUnverified)
    }
    fn withdraw(&self, _: Scope) {}
}

/// The Coinbase CLI, W09 for reading and W12 for the one approved signature.
pub trait Cdp: Send + Sync {
    fn open(&self, purpose: CdpPurpose) -> Reply<'_, CdpId>;
    /// One JSON-RPC message and its answer, `None` after a notification. After an error the CLI has to be closed.
    fn exchange<'a>(&'a self, id: &'a CdpId, message: Value) -> Reply<'a, Option<Value>>;
    fn close(&self, id: &CdpId);
    /// The service has ended.
    fn close_all(&self);
}
pub struct NoCdp;
impl Cdp for NoCdp {
    fn open(&self, _: CdpPurpose) -> Reply<'_, CdpId> {
        refuse(ErrorCode::ProviderUnavailable)
    }
    fn exchange<'a>(&'a self, _: &'a CdpId, _: Value) -> Reply<'a, Option<Value>> {
        refuse(ErrorCode::ProviderUnavailable)
    }
    fn close(&self, _: &CdpId) {}
    fn close_all(&self) {}
}

fn refuse<'a, T: Send + 'a>(code: ErrorCode) -> Reply<'a, T> {
    Box::pin(async move { Err(code) })
}
