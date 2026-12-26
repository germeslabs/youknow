//! The consent window. It is a web view for the layout only: Rust draws its page, no script is allowed in it, and it has no
//! permission in `capabilities/`. Rust sees the answer as an attempt to follow one of its two links.

use super::{ConsentDesk, ConsentScreen, Decision, Serial, page};
use crate::{Desk, view::PendingRequest};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Manager, Runtime, Url, WebviewUrl, WebviewWindowBuilder,
    http::{Response, StatusCode, header},
    webview::NewWindowResponse,
};
use youknow_wallet_host::WindowView;

pub const SCHEME: &str = "consent";
const LABEL: &str = "consent-";
/// The second click of a double click on "Review and confirm" must not land on "Pay".
const SETTLE: Duration = Duration::from_millis(700);

pub struct TauriScreen<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> ConsentScreen for TauriScreen<R> {
    fn announce(&self, request: Option<PendingRequest>) {
        let is_waiting = request.is_some();
        let screen = &self.0.state::<Desk>().screen;
        screen.announce(request);
        if is_waiting {
            youknow_wallet_host::Window::show(&**screen, WindowView::Setup);
        }
    }
    fn open(&self, serial: Serial) {
        let app = self.0.clone();
        // Windows cannot make a web view inside of a command.
        tauri::async_runtime::spawn(async move {
            if let Err(error) = open_page(&app, serial) {
                eprintln!("The consent window cannot open: {error}");
            }
        });
    }
    fn close(&self, serial: Serial) {
        if let Some(window) = self.0.get_webview_window(&label(serial)) {
            let _ = window.destroy();
        }
    }
}

fn label(serial: Serial) -> String {
    format!("{LABEL}{serial}")
}

fn open_page<R: Runtime>(app: &AppHandle<R>, serial: Serial) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(&label(serial)) {
        window.unminimize()?;
        return window.set_focus();
    }
    let url = Url::parse("consent://localhost/").expect("the address is valid");
    let opened = Instant::now();
    let handle = app.clone();
    let builder = WebviewWindowBuilder::new(app, label(serial), WebviewUrl::CustomProtocol(url))
        .title("Confirm · YouKnow Wallet")
        .inner_size(480.0, 640.0)
        .min_inner_size(400.0, 420.0)
        .center()
        .focused(true)
        .incognito(true)
        .devtools(false)
        .on_navigation(move |url| {
            let decision = match target(url) {
                Some("/") => return true,
                Some(page::APPROVE) if opened.elapsed() >= SETTLE => Decision::Approve,
                Some(page::DECLINE) => Decision::Decline,
                _ => return false,
            };
            let desk = handle.state::<ConsentDesk>().inner().clone();
            tauri::async_runtime::spawn_blocking(move || desk.decide(serial, decision));
            false
        })
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false);
    // On Linux Tauri registers a scheme once for each data folder, but a private window has a context of its own. Every private
    // window after the first one could not load its page. So all consent windows share one folder. Their page is `no-store`.
    #[cfg(target_os = "linux")]
    let builder = builder
        .incognito(false)
        .data_directory(app.path().app_cache_dir()?.join("consent"));
    let window = builder.build()?;
    // The question can have ended while the window was made, and then nobody closes it.
    if app.state::<ConsentDesk>().shown(serial).is_none() {
        window.destroy()?;
    }
    Ok(())
}

/// The path, when the address is one of this window.
fn target(url: &Url) -> Option<&str> {
    let is_own = match (url.scheme(), url.host_str()) {
        (SCHEME, Some("localhost")) => true,
        // How Windows spells it.
        ("http" | "https", Some("consent.localhost")) => cfg!(windows),
        _ => false,
    };
    (is_own && url.query().is_none()).then(|| url.path())
}

/// Answers the web view with the label `label`. Every other one, also the main window, gets nothing.
pub fn serve_page(desk: &ConsentDesk, label: &str, path: &str) -> Response<Vec<u8>> {
    let shown = label
        .strip_prefix(LABEL)
        .filter(|_| path == "/")
        .and_then(|serial| serial.parse().ok())
        .and_then(|serial| desk.shown(serial));
    let (status, body) = match shown {
        Some((summary, left)) => (StatusCode::OK, page::consent_page(&summary, left)),
        None => (StatusCode::NOT_FOUND, String::new()),
    };
    let mut response = Response::new(body.into_bytes());
    *response.status_mut() = status;
    for (name, value) in [
        (header::CONTENT_TYPE, "text/html; charset=utf-8"),
        (
            header::CONTENT_SECURITY_POLICY,
            page::CONTENT_SECURITY_POLICY,
        ),
        (header::CACHE_CONTROL, "no-store"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ] {
        let value = header::HeaderValue::from_static(value);
        response.headers_mut().insert(name, value);
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_only_the_addresses_of_its_own_window() {
        let path = |url: &str| target(&url.parse().unwrap()).map(str::to_owned);
        assert_eq!(
            path("consent://localhost/approve").as_deref(),
            Some("/approve")
        );
        for foreign in [
            "consent://other/approve",
            "consent://localhost/approve?x=1",
            "tauri://localhost/approve",
            "https://consent.example/approve",
            "about:blank",
        ] {
            assert_eq!(path(foreign), None, "{foreign}");
        }
    }
}
