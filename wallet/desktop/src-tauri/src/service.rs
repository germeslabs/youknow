use crate::{
    settings::Settings,
    view::{Asker, Client, Outcome, PendingRequest, View},
};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tokio_util::sync::CancellationToken;
use youknow_wallet_ipc::{
    BuyForecast, ErrorCode, GetPurchaseStatus, Guard, Hello, OpenForecast, Opening, PeerEvidence,
    ProfileState, Purchase, PurchaseStatus, RequestId, SetupState, Wallet, WalletService,
    WireError,
};

/// The window, as far as the service needs it.
pub trait Window: Send + Sync + 'static {
    /// Shows the one window and brings it to the front.
    fn show(&self);
    fn update(&self, view: &View);
}

/// The prompts of the system. Only here can the owner choose a file or agree to something. W05 and W12 bring them.
pub trait Prompts: Send + Sync + 'static {
    fn choose_credentials(&self, generation: u32) -> Outcome;
    fn review(&self, request: &PendingRequest, generation: u32) -> Outcome;
}

pub struct NoPrompts;
impl Prompts for NoPrompts {
    fn choose_credentials(&self, _: u32) -> Outcome {
        Outcome::Unavailable
    }
    fn review(&self, _: &PendingRequest, _: u32) -> Outcome {
        Outcome::Unavailable
    }
}

/// Which program is at the other end. Each system answers in its own way: W06, W07 and W08.
pub trait Platform: Send + Sync + 'static {
    /// `None` when it is not proven. `unbound` keeps the process out.
    fn identify(&self, peer: &PeerEvidence) -> Result<Option<Client>, ErrorCode>;
}

/// The channel has already refused other users. Any program of this user passes, so everything that needs more than the
/// window answers `isolation_unverified`.
pub struct AnyProgramOfThisUser;
impl Platform for AnyProgramOfThisUser {
    fn identify(&self, _: &PeerEvidence) -> Result<Option<Client>, ErrorCode> {
        Ok(None)
    }
}

/// The one owner of the profile. Agents reach it through the channel, the page through the commands of Tauri.
pub struct Service {
    view: Mutex<View>,
    window: Box<dyn Window>,
    prompts: Box<dyn Prompts>,
}

/// An agent that was let in, for one generation of the profile.
pub struct Caller {
    client: Option<Client>,
    generation: u32,
}

impl Service {
    pub fn new(view: View, window: Box<dyn Window>, prompts: Box<dyn Prompts>) -> Self {
        Self {
            view: Mutex::new(view),
            window,
            prompts,
        }
    }

    fn lock(&self) -> MutexGuard<'_, View> {
        self.view.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn view(&self) -> View {
        self.lock().clone()
    }

    fn change(&self, edit: impl FnOnce(&mut View)) {
        let view = {
            let mut view = self.lock();
            edit(&mut view);
            view.revision += 1;
            view.clone()
        };
        self.window.update(&view);
    }

    /// What the owner has to decide next. One at a time.
    pub fn set_request(&self, request: Option<PendingRequest>) {
        self.change(|view| view.request = request);
    }

    pub fn show(&self) {
        self.window.show();
    }

    /// The page asks to choose the credential files. What it sends cannot name one.
    pub fn request_import(&self, generation: u32) -> Outcome {
        let view = self.view();
        if view.generation != generation || view.state != ProfileState::Unconfigured {
            return Outcome::Stale;
        }
        self.prompts.choose_credentials(generation)
    }

    /// The page asks to open the prompt for a waiting request. This is not a consent.
    pub fn request_review(&self, generation: u32, id: &RequestId) -> Outcome {
        let view = self.view();
        match view.request {
            Some(request) if view.generation == generation && request.id() == id => {
                self.prompts.review(&request, generation)
            }
            _ => Outcome::Stale,
        }
    }

    /// Every import, reconnect or change of the address. Whatever was asked of the old profile is void, and so are the
    /// connections of the agents: they have to introduce themselves again.
    pub fn replace_profile(&self, edit: impl FnOnce(&mut View)) {
        self.change(|view| {
            view.generation += 1;
            view.request = None;
            view.setup_asked_by = None;
            edit(view);
        });
    }

    /// Nothing is proven about any environment yet, so the answer is never yes. W02 decides where it may become one.
    fn refuse_money(&self) -> WireError {
        match self.lock().state {
            ProfileState::Disabled => ErrorCode::WalletDisabled,
            ProfileState::DeletePending => ErrorCode::DeletePending,
            ProfileState::Ready | ProfileState::Blocked => ErrorCode::IsolationUnverified,
            ProfileState::Unconfigured
            | ProfileState::Importing
            | ProfileState::ChoosingAddress
            | ProfileState::VerifyingPolicy => ErrorCode::WalletNotConfigured,
        }
        .into()
    }
}

impl WalletService for Service {
    type Caller = Caller;

    fn generation(&self, caller: &Caller) -> u32 {
        caller.generation
    }
    fn is_current(&self, caller: &Caller) -> bool {
        self.lock().generation == caller.generation
    }

    async fn setup_wallet(
        &self,
        caller: &Caller,
        _: CancellationToken,
    ) -> Result<SetupState, WireError> {
        let asker = Asker {
            client: caller.client,
        };
        if self.lock().setup_asked_by != Some(asker) {
            self.change(|view| view.setup_asked_by = Some(asker));
        }
        self.window.show();
        Ok(SetupState {
            state: self.lock().state,
        })
    }

    async fn get_wallet(&self, _: &Caller, _: CancellationToken) -> Result<Wallet, WireError> {
        let view = self.view();
        Ok(Wallet {
            state: view.state,
            chain_id: view.chain_id,
            address: view.address,
            balance: view.balance,
            can_buy: false,
            max_price: view.max_price,
            markets: view.markets,
            checks: view.checks,
        })
    }

    async fn buy_forecast(
        &self,
        _: &Caller,
        _: BuyForecast,
        _: CancellationToken,
    ) -> Result<Purchase, WireError> {
        Err(self.refuse_money())
    }

    async fn get_purchase_status(
        &self,
        _: &Caller,
        _: GetPurchaseStatus,
        _: CancellationToken,
    ) -> Result<PurchaseStatus, WireError> {
        // No purchase can have been made. The journal of W13 answers here later.
        Err(ErrorCode::NotFound.into())
    }

    async fn open_forecast(
        &self,
        _: &Caller,
        _: OpenForecast,
        _: CancellationToken,
    ) -> Result<Opening, WireError> {
        Err(self.refuse_money())
    }
}

pub struct ProfileGuard {
    pub settings: Settings,
    pub platform: Box<dyn Platform>,
    pub service: Arc<Service>,
}
impl Guard for ProfileGuard {
    type Caller = Caller;

    async fn verify_peer(&self, peer: &PeerEvidence, hello: &Hello) -> Result<Caller, WireError> {
        // The names come from the message and only choose the profile. The right comes from the process.
        let client = self.platform.identify(peer)?;
        let Settings {
            installation_id,
            profile_id,
            ..
        } = &self.settings;
        if hello.installation_id != *installation_id || hello.profile_id != *profile_id {
            return Err(ErrorCode::Unbound.into());
        }
        Ok(Caller {
            client,
            generation: self.service.lock().generation,
        })
    }
}
