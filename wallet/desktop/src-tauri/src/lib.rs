//! The desktop app: one window for the owner and the trusted service for the agents, in one process.
//!
//! The page in the window is not trusted. It gets a `View` and may press four buttons, see `capabilities/main.json`.

mod consent;
mod service;
mod settings;
mod view;

pub use consent::{ConsentDesk, Decision, Screen, Serial, serve_page};
pub use service::{
    AnyProgramOfThisUser, Caller, NoPrompts, Platform, ProfileGuard, Prompts, Service, Window,
};
pub use settings::Settings;
pub use view::{Asker, CHAIN_ID, Client, Outcome, PendingRequest, View};

use std::sync::Arc;
use tauri::{
    AppHandle, Emitter, Manager, Runtime, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent, webview::NewWindowResponse,
};
use youknow_wallet_approval::NoOwnerCheck;
use youknow_wallet_ipc::{BindError, Endpoint, RequestId};

const WINDOW: &str = "main";
const VIEW_EVENT: &str = "view";

#[derive(Debug, thiserror::Error)]
pub enum StartError {
    #[error("this user has no home folder")]
    NoHome,
    #[error(transparent)]
    Settings(#[from] std::io::Error),
    #[error(transparent)]
    Window(#[from] tauri::Error),
    #[error("cannot read the simulated state: {0}")]
    Simulation(String),
}

#[tauri::command]
fn get_view(service: State<'_, Arc<Service>>) -> View {
    service.view()
}
#[tauri::command]
fn request_import(service: State<'_, Arc<Service>>, generation: u32) -> Outcome {
    service.request_import(generation)
}
#[tauri::command]
fn request_review(
    service: State<'_, Arc<Service>>,
    generation: u32,
    request_id: RequestId,
) -> Outcome {
    service.request_review(generation, &request_id)
}
#[tauri::command]
fn quit<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

/// The commands, for the app and for the tests of its permissions.
pub fn with_commands<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.invoke_handler(tauri::generate_handler![
        get_view,
        request_import,
        request_review,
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
    fn update(&self, view: &View) {
        let _ = self.0.emit_to(WINDOW, VIEW_EVENT, view);
    }
}

pub fn run() -> Result<(), StartError> {
    let home = std::env::home_dir().ok_or(StartError::NoHome)?;
    let settings = Settings::load(&home)?;
    let view = first_view(&settings)?;
    let endpoint = Endpoint::new(&home, &settings.installation_id);

    let builder = tauri::Builder::default()
        // Has to be the first plugin. A second start only brings the window to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            app.state::<Arc<Service>>().show();
        }))
        .register_uri_scheme_protocol(consent::SCHEME, |context, request| {
            match context.app_handle().try_state::<ConsentDesk>() {
                Some(desk) => serve_page(&desk, context.webview_label(), request.uri().path()),
                None => tauri::http::Response::default(),
            }
        })
        .setup(move |app| {
            let handle = app.handle();
            let service = Arc::new(Service::new(
                view,
                Box::new(TauriWindow(handle.clone())),
                Box::new(consent::ConsentPrompts(handle.clone())),
            ));
            app.manage(Arc::clone(&service));
            // The host channel will call `ask` here. Without a proven check of the owner every answer is a refusal.
            app.manage(ConsentDesk::new(
                unix_now,
                Box::new(NoOwnerCheck),
                Box::new(consent::TauriScreen(handle.clone())),
            ));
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
            open_window(handle)?;
            #[cfg(feature = "simulation")]
            simulate_request(handle);
            let guard = ProfileGuard {
                settings,
                platform: Box::new(AnyProgramOfThisUser),
                service: Arc::clone(&service),
            };
            tauri::async_runtime::spawn(youknow_wallet_ipc::run(
                listener,
                Arc::new(guard),
                service,
            ));
            Ok(())
        })
        .on_window_event(|window, event| {
            // The service goes on for the agents. "Quit" in the settings ends it. A closed consent window is no answer: the
            // main window still shows the request.
            if window.label() == WINDOW
                && let WindowEvent::CloseRequested { api, .. } = event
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
                _app.state::<Arc<Service>>().show();
            }
        });
    Ok(())
}

fn open_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<WebviewWindow<R>> {
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::default())
        .title("YouKnow Wallet")
        .inner_size(460.0, 680.0)
        .min_inner_size(380.0, 520.0)
        // Nothing of the page is kept on the disk.
        .incognito(true)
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
        match serde_json::from_value(request) {
            Ok(request) => eprintln!("The owner's answer: {:?}", desk.ask(request).await),
            Err(error) => eprintln!("No simulated request {name}: {error}"),
        }
    });
}

#[cfg(not(feature = "simulation"))]
fn first_view(settings: &Settings) -> Result<View, StartError> {
    Ok(View::unconfigured(settings.generation))
}

/// `YOUKNOW_WALLET_VIEW` names a state of `desktop/fixtures/views.json`.
#[cfg(feature = "simulation")]
fn first_view(settings: &Settings) -> Result<View, StartError> {
    let Ok(name) = std::env::var("YOUKNOW_WALLET_VIEW") else {
        return Ok(View::unconfigured(settings.generation));
    };
    let views: std::collections::BTreeMap<String, View> =
        serde_json::from_str(include_str!("../../fixtures/views.json"))
            .map_err(|error| StartError::Simulation(error.to_string()))?;
    views
        .get(&name)
        .cloned()
        .ok_or(StartError::Simulation(format!("no view {name}")))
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
