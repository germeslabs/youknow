//! The native parts of the wallet, connected with each other. Each has a crate of its own.

#[cfg(not(feature = "markers"))]
use crate::Held;
#[cfg(all(target_os = "macos", feature = "markers"))]
use crate::markers::system_store;
#[cfg(feature = "markers")]
use crate::markers::{MarkerDialogs, coinbase_stand_in};
use crate::{ConsentDesk, Settings, SystemDialogs};
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;
use youknow_registration::{ClientSettings, Locations, Registrations};
use youknow_wallet_approval::{Refusal, SigningPermit};
use youknow_wallet_coinbase::{
    ApiKey, Cli, Coinbase, Consent, Keys, Permit, StartReading, StartSigning, Started,
};
use youknow_wallet_host::{
    Approvals, Cdp, Credentials, Launch, NoApprovals, NoCdp, NoCredentials, NoRegistration,
    ProfileKey, Registration, Reply,
};
use youknow_wallet_import::{ApiKeySecret, native::StoredCredentials, store::SecretItems};
#[cfg(all(target_os = "macos", not(feature = "markers")))]
use youknow_wallet_import::{
    Secret,
    store::{ItemName, StoreError},
};
use youknow_wallet_ipc::ErrorCode;

/// What the host may do besides the window. Who an agent is and whether money may move is not among it: that stays
/// `Unproven` until W02 has shown that only this app can sign.
pub struct Parts {
    pub credentials: Box<dyn Credentials>,
    pub registration: Box<dyn Registration>,
    pub approvals: Box<dyn Approvals>,
    pub cdp: Box<dyn Cdp>,
}

/// The programs of one installation. A build that was not packaged has no server for agents and no Coinbase CLI: the page
/// "Agents" then says so, and every question to Coinbase is refused.
pub struct Installed {
    app: PathBuf,
    node: PathBuf,
    service: PathBuf,
    cli: PathBuf,
    /// The only one that an agent client may start.
    server: PathBuf,
}
impl Installed {
    pub fn beside_this_program(launch: &Launch, resources: &Path) -> std::io::Result<Self> {
        let app = std::env::current_exe()?;
        let server = app.with_file_name(if cfg!(windows) {
            "youknow-wallet-agent.exe"
        } else {
            "youknow-wallet-agent"
        });
        Ok(Self {
            node: launch.node.clone(),
            service: launch.script.clone(),
            cli: resources.join("runtime/cdp-cli"),
            app,
            server,
        })
    }
}

impl Parts {
    /// As every build for users has them: no key comes in, and the Coinbase CLI does not start.
    #[cfg(not(feature = "markers"))]
    pub(crate) fn held(self) -> Self {
        Self {
            credentials: Box::new(Held(self.credentials)),
            cdp: Box::new(Held(self.cdp)),
            ..self
        }
    }

    /// For the tests of the window. Every part refuses.
    pub fn absent() -> Self {
        Self {
            credentials: Box::new(NoCredentials),
            registration: Box::new(NoRegistration),
            approvals: Box::new(NoApprovals),
            cdp: Box::new(NoCdp),
        }
    }

    /// `consent` is the desk whose window the owner answers.
    pub fn of_this_system<R: Runtime>(
        app: &AppHandle<R>,
        settings: &Settings,
        home: &Path,
        installed: &Installed,
        consent: &ConsentDesk,
    ) -> Self {
        // One object for both: a second store beside it could write at the same time.
        let dialogs = SystemDialogs(app.clone());
        #[cfg(feature = "markers")]
        let dialogs = MarkerDialogs(dialogs);
        let credentials = StoredCredentials::new(
            settings.installation_id.clone(),
            system_store(),
            Box::new(dialogs),
        );
        let desk = consent.clone();
        let cli = Cli::new(installed.node.clone(), installed.cli.clone());
        #[cfg(feature = "markers")]
        let cli = coinbase_stand_in(cli);
        let cdp = Coinbase::new(
            cli,
            Box::new(LentKeys(credentials.clone())),
            Box::new(Decisions(move |request: &Value| desk.permit(request))),
        );
        let registrations = Registrations::new(home.join(".youknow/registrations.json"));
        let registration: Box<dyn Registration> = match Locations::of_user() {
            Some(locations) => Box::new(ClientSettings {
                registrations,
                locations,
                server: installed.server.clone(),
                private: vec![
                    installed.app.clone(),
                    installed.node.clone(),
                    installed.service.clone(),
                    installed.cli.join("dist/index.js"),
                ],
            }),
            None => Box::new(NoRegistration),
        };
        Self {
            credentials: Box::new(credentials),
            registration,
            approvals: Box::new(consent.clone()),
            cdp: Box::new(cdp),
        }
    }
}

#[cfg(target_os = "linux")]
fn system_store() -> youknow_wallet_store_linux::SecretServiceStore {
    youknow_wallet_store_linux::SecretServiceStore::of_this_user()
}
#[cfg(windows)]
fn system_store() -> youknow_wallet_store_windows::WindowsStore {
    youknow_wallet_store_windows::WindowsStore::new()
}
/// Only an app that is signed by a team has a keychain of its own. The build of a release names the team.
#[cfg(all(target_os = "macos", not(feature = "markers")))]
fn system_store() -> MacStore {
    use youknow_wallet_store_macos::keychain::{AccessGroup, Keychain};
    MacStore(
        option_env!("YOUKNOW_APPLE_TEAM")
            .and_then(|team| AccessGroup::new(team, "markets.youknow.wallet").ok())
            .map(Keychain::data_protection),
    )
}
#[cfg(all(target_os = "macos", not(feature = "markers")))]
struct MacStore(Option<youknow_wallet_store_macos::keychain::Keychain>);
#[cfg(all(target_os = "macos", not(feature = "markers")))]
impl MacStore {
    fn keychain(&self) -> Result<&youknow_wallet_store_macos::keychain::Keychain, StoreError> {
        self.0.as_ref().ok_or(StoreError::Unavailable)
    }
}
#[cfg(all(target_os = "macos", not(feature = "markers")))]
impl SecretItems for MacStore {
    fn probe(&self) -> Result<(), StoreError> {
        self.keychain()?.probe()
    }
    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError> {
        self.keychain()?.put(name, value)
    }
    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError> {
        self.keychain()?.get(name)
    }
    fn delete(&self, name: &ItemName) -> Result<(), StoreError> {
        self.keychain()?.delete(name)
    }
}

/// A clone of the credentials that the host has.
struct LentKeys<S>(StoredCredentials<S>);

impl<S: SecretItems + Send + 'static> Keys for LentKeys<S> {
    fn lend_api_key<'a>(
        &'a self,
        profile: &'a ProfileKey,
        start: StartReading,
    ) -> Reply<'a, Started> {
        Box::pin(self.0.with_api_key(profile, |key| start(exposed(key))))
    }
    fn lend_signing_keys<'a>(
        &'a self,
        profile: &'a ProfileKey,
        start: StartSigning,
    ) -> Reply<'a, Started> {
        Box::pin(self.0.with_buyer_secrets(profile, |secrets| {
            start(exposed(secrets.api_key()), secrets.wallet_secret().expose())
        }))
    }
}

fn exposed(key: &ApiKeySecret) -> ApiKey<'_> {
    ApiKey {
        id: key.key_id.expose(),
        secret: key.key_secret.expose(),
    }
}

/// `take` is `ConsentDesk::permit` of a clone of the desk that the host has.
struct Decisions<F>(F);

impl<F: Fn(&Value) -> Result<SigningPermit, ErrorCode> + Send + Sync> Consent for Decisions<F> {
    fn take(&self, request: &Value) -> Result<Box<dyn Permit>, ErrorCode> {
        Ok(Box::new(Decision((self.0)(request)?)))
    }
}

struct Decision(SigningPermit);

impl Permit for Decision {
    fn call(&self) -> (&str, &Value) {
        let call = self.0.call();
        (call.tool, &call.arguments)
    }
    fn claim(&mut self, tool: &str, arguments: &Value) -> Result<(), ErrorCode> {
        self.0.claim(tool, arguments).map_err(code_of)
    }
    fn cancelled(&self) -> CancellationToken {
        self.0.cancelled().clone()
    }
    fn deadline(&self) -> u64 {
        self.0.deadline()
    }
    fn release(self: Box<Self>) -> Result<(), ErrorCode> {
        self.0.release(()).map_err(code_of)
    }
}

fn code_of(refusal: Refusal) -> ErrorCode {
    match refusal {
        Refusal::ConsentExpired => ErrorCode::ConsentExpired,
        _ => ErrorCode::Cancelled,
    }
}
