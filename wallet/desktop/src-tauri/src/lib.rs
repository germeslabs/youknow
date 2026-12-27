//! The desktop app: one window for the owner, and the native host of the wallet service.
//!
//! The rules of the wallet are in the service, `wallet/src/wallet/service/`. The page in the window is not trusted. It
//! gets a `View` and may press a few buttons, see `capabilities/main.json`.

mod clients;
mod consent;
mod dialogs;
mod held;
#[cfg(feature = "markers")]
mod markers;
mod parts;
mod screen;
mod settings;
mod view;

pub use clients::{Offers, ShownClient, Written};
pub use consent::{ConsentDesk, ConsentScreen, Decision, Serial, serve_page};
pub use dialogs::SystemDialogs;
pub use held::Held;
pub use parts::{Installed, Parts};
pub use screen::{Screen, Window};
pub use settings::Settings;
pub use view::{Account, Asker, Outcome, PendingRequest, View};

use std::{path::Path, sync::Arc};
use tauri::{
    AppHandle, Emitter, Manager, Runtime, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent, webview::NewWindowResponse,
};
use youknow_wallet_approval::NoOwnerCheck;
use youknow_wallet_host::{
    Launch, Native, Service, ServiceRequest, Unproven, WindowAction, WindowView,
};
use youknow_wallet_ipc::{BindError, Endpoint, ErrorCode, RequestId};

const WINDOW: &str = "main";
const VIEW_EVENT: &str = "view";
#[cfg(not(feature = "markers"))]
const TITLE: &str = "YouKnow Wallet";
#[cfg(feature = "markers")]
const TITLE: &str = markers::NOTICE;

#[derive(Debug, thiserror::Error)]
pub enum StartError {
    #[error("this user has no home folder")]
    NoHome,
    #[error(transparent)]
    Settings(#[from] std::io::Error),
    #[error(transparent)]
    Window(#[from] tauri::Error),
}

/// What the commands of the page work on.
pub struct Desk {
    pub settings: Settings,
    pub screen: Arc<Screen>,
    pub service: Arc<Service>,
    pub offers: Offers,
}
impl Desk {
    pub fn new(settings: Settings, window: Box<dyn Window>, parts: Parts) -> Self {
        // Also no real key comes in: any program of the same user could read it and sign without this app.
        #[cfg(not(feature = "markers"))]
        let parts = parts.held();
        let screen = Arc::new(Screen::new(window));
        let native = Native {
            window: Box::new(Arc::clone(&screen)),
            // Until W02 has shown that only this app can sign, nothing is bought. The checks of W06, W07 and W08 come here.
            platform: Box::new(Unproven),
            credentials: parts.credentials,
            registration: parts.registration,
            approvals: parts.approvals,
            cdp: parts.cdp,
        };
        let service = Arc::new(Service::new(settings.installation_id.clone(), native));
        Self {
            settings,
            screen,
            service,
            offers: Offers::default(),
        }
    }
}

/// The desk that the app runs with. Without a proven check of the owner every answer is a refusal.
pub fn consent_desk(screen: Box<dyn ConsentScreen>) -> ConsentDesk {
    ConsentDesk::new(unix_now, Box::new(NoOwnerCheck), screen)
}

#[tauri::command]
fn get_view(desk: State<'_, Desk>) -> Option<View> {
    desk.screen.view()
}
/// A button for which the service has something to do. It checks whether the page showed something current.
#[tauri::command]
async fn act(
    desk: State<'_, Desk>,
    generation: u32,
    action: WindowAction,
) -> Result<Outcome, ErrorCode> {
    let action = ServiceRequest::WindowAction {
        profile_id: desk.settings.profile_id.clone(),
        generation,
        action,
    };
    match desk.service.ask(action).await {
        Ok(_) => Ok(Outcome::Started),
        Err(error) if error.code == ErrorCode::Unbound => Ok(Outcome::Stale),
        Err(error) if error.code == ErrorCode::Internal => Err(error.code),
        Err(_) => Ok(Outcome::Unavailable),
    }
}
/// The page asks to open the consent window for a waiting request. This is not a consent.
#[tauri::command]
fn request_review(
    desk: State<'_, Desk>,
    consent: State<'_, ConsentDesk>,
    generation: u32,
    request_id: RequestId,
) -> Outcome {
    let is_shown = desk.screen.view().is_some_and(|view| {
        view.generation == generation && view.request.is_some_and(|one| *one.id() == request_id)
    });
    if is_shown && consent.review(&request_id) {
        Outcome::Started
    } else {
        Outcome::Stale
    }
}
/// The agent clients on this computer, each with the change that would connect it. Nothing is written here.
#[tauri::command]
async fn find_clients(desk: State<'_, Desk>) -> Result<Vec<ShownClient>, ErrorCode> {
    let registration = &*desk.service.native().registration;
    let settings = &desk.settings;
    desk.offers
        .renew(
            registration,
            &settings.profile_id,
            &settings.launch_profile(),
        )
        .await
}
/// Writes one of the changes that `find_clients` answered last, after the owner agreed to it on the page.
#[tauri::command]
async fn connect_client(desk: State<'_, Desk>, id: RequestId) -> Result<Written, ErrorCode> {
    desk.offers.write(&id).await
}
#[tauri::command]
fn quit<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

/// The commands, for the app and for the tests of its permissions.
pub fn with_commands<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.invoke_handler(tauri::generate_handler![
        get_view,
        act,
        request_review,
        find_clients,
        connect_client,
        quit
    ])
}

pub fn context<R: Runtime>() -> tauri::Context<R> {
    tauri::generate_context!()
}

struct TauriWindow<R: Runtime>(AppHandle<R>);
impl<R: Runtime> Window for TauriWindow<R> {
    fn show(&self) {
        if let Some(window) = self.0.get_webview_window(WINDOW) {
            // A window that cannot be shown is no reason to fail the agent's call.
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
    fn update(&self, view: Option<&View>) {
        let _ = self.0.emit_to(WINDOW, VIEW_EVENT, view);
    }
}

pub fn run() -> Result<(), StartError> {
    #[cfg(feature = "markers")]
    markers::announce()?;
    let home = std::env::home_dir().ok_or(StartError::NoHome)?;
    let settings = Settings::load(&home)?;
    let endpoint = Endpoint::new(&home, &settings.installation_id);

    let builder = tauri::Builder::default()
        // Has to be the first plugin. A second start only brings the window to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .register_uri_scheme_protocol(consent::SCHEME, |context, request| {
            match context.app_handle().try_state::<ConsentDesk>() {
                Some(desk) => serve_page(&desk, context.webview_label(), request.uri().path()),
                None => tauri::http::Response::default(),
            }
        })
        .setup(move |app| {
            let handle = app.handle();
            let bound = tauri::async_runtime::block_on(async { endpoint.bind() });
            let listener = match bound {
                Ok(listener) => listener,
                // Without a session bus the plugin above cannot find the first one.
                Err(BindError::AlreadyRunning) => {
                    eprintln!("YouKnow Wallet is already running.");
                    std::process::exit(0);
                }
                Err(error) => return Err(error.into()),
            };
            let consent = consent_desk(Box::new(consent::TauriScreen(handle.clone())));
            let resources = app.path().resource_dir()?;
            let launch = launch(&resources, home);
            let parts = Parts::of_this_system(
                handle,
                &settings,
                &launch.home,
                &Installed::beside_this_program(&launch, &resources)?,
                &consent,
            );
            let desk = Desk::new(settings, Box::new(TauriWindow(handle.clone())), parts);
            let service = Arc::clone(&desk.service);
            #[cfg(feature = "simulation")]
            let is_simulated = simulate(&desk.screen)?;
            app.manage(desk);
            app.manage(consent);
            #[cfg(feature = "simulation")]
            if is_simulated {
                open_window(handle)?;
                simulate_request(handle);
                return Ok(());
            }
            // Before the window: Windows needs seconds to create one, and lets a single agent wait until `accept`.
            tauri::async_runtime::spawn(youknow_wallet_host::run(launch, listener, service));
            open_window(handle)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // The service goes on for the agents. "Quit" in the settings ends it. A closed consent window is no answer: the
            // main window still shows the request.
            if let WindowEvent::CloseRequested { api, .. } = event
                && window.label() == WINDOW
            {
                api.prevent_close();
                let _ = window.hide();
            }
        });
    with_commands(builder)
        .build(context())?
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show(_app);
            }
        });
    Ok(())
}

fn show<R: Runtime>(app: &AppHandle<R>) {
    // Not there yet while the first one is starting.
    if let Some(desk) = app.try_state::<Desk>() {
        youknow_wallet_host::Window::show(&*desk.screen, WindowView::Setup);
    }
}

/// `tooling/copy-runtime.ts` fills this folder, and Tauri puts it into the app.
fn launch(resources: &Path, home: std::path::PathBuf) -> Launch {
    let runtime = resources.join("runtime");
    Launch {
        node: runtime.join(if cfg!(windows) { "node.exe" } else { "node" }),
        script: runtime.join("service.js"),
        home,
    }
}

fn open_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<WebviewWindow<R>> {
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::default())
        .title(TITLE)
        .inner_size(460.0, 680.0)
        .min_inner_size(380.0, 520.0)
        // Nothing of the page is kept on the disk.
        .incognito(true)
        .data_directory(app.path().app_local_data_dir()?.join("webview"))
        .devtools(cfg!(debug_assertions))
        .on_navigation(is_own_page)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .build()
}

/// Tauri also refuses commands from other pages. This keeps such a page from being shown at all.
fn is_own_page(url: &tauri::Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) => true,
        ("http" | "https", Some("tauri.localhost")) => cfg!(windows),
        ("http", Some("localhost")) => cfg!(debug_assertions) && url.port() == Some(5183),
        _ => false,
    }
}

/// `YOUKNOW_WALLET_VIEW` names a state of `desktop/fixtures/views.json`. It is shown without a service.
#[cfg(feature = "simulation")]
fn simulate(screen: &Screen) -> Result<bool, Box<dyn std::error::Error>> {
    let Ok(name) = std::env::var("YOUKNOW_WALLET_VIEW") else {
        return Ok(false);
    };
    let mut views: serde_json::Value =
        serde_json::from_str(include_str!("../../fixtures/views.json"))?;
    let serde_json::Value::Object(view) = views[&name].take() else {
        return Err(format!("there is no view {name}").into());
    };
    let request = serde_json::from_value(view["request"].clone())?;
    youknow_wallet_host::Window::publish(screen, view).map_err(|_| "the view is not valid")?;
    screen.announce(request);
    Ok(true)
}

fn unix_now() -> u64 {
    std::time::SystemTime::UNIX_EPOCH
        .elapsed()
        .map_or(0, |time| time.as_secs())
}

/// `YOUKNOW_WALLET_ASK` names a request of `wallet/tests/vectors/approvals.json`. It gets 60 seconds from now.
#[cfg(feature = "simulation")]
fn simulate_request<R: Runtime>(app: &AppHandle<R>) {
    let Ok(name) = std::env::var("YOUKNOW_WALLET_ASK") else {
        return;
    };
    let vectors: serde_json::Value =
        serde_json::from_str(include_str!("../../../tests/vectors/approvals.json"))
            .expect("the vectors are JSON");
    let mut request = vectors["requests"][&name].clone();
    let deadline = unix_now() + 60;
    request["deadline"] = deadline.into();
    let (field, end) = match name.as_str() {
        "pay" => ("/action/authorization/validBefore", deadline + 25),
        _ => ("/action/expiresAt", deadline),
    };
    if let Some(value) = request.pointer_mut(field) {
        *value = end.to_string().into();
    }
    let desk = app.state::<ConsentDesk>().inner().clone();
    tauri::async_runtime::spawn(async move {
        let answer = youknow_wallet_host::Approvals::request(&desk, request).await;
        eprintln!("The owner's answer: {answer:?}");
    });
}

#[cfg(test)]
mod tests {
    use super::is_own_page;

    #[test]
    fn shows_only_its_own_page() {
        let is_own = |url: &str| is_own_page(&url.parse().unwrap());
        assert!(is_own("tauri://localhost/index.html"));
        for foreign in [
            "https://app.youknow.markets/",
            "file:///etc/passwd",
            "http://localhost:3000/",
            "tauri://evil/",
            "data:text/html,x",
            "javascript:1",
        ] {
            assert!(!is_own(foreign), "{foreign}");
        }
    }
}
