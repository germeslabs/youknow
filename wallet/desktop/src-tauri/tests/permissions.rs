//! What the page can reach with the real configuration of the app: `tauri.conf.json`, `capabilities/` and the commands.

use serde_json::{Value, json};
use std::sync::Arc;
use tauri::{
    WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};
use youknow_wallet_desktop::*;

struct Nobody;
impl Window for Nobody {
    fn show(&self) {}
    fn update(&self, _: &View) {}
}

fn app() -> tauri::App<MockRuntime> {
    let view = View::unconfigured(0);
    let service = Service::new(view, Box::new(Nobody), Box::new(NoPrompts));
    with_commands(mock_builder())
        .manage(Arc::new(service))
        .build(context())
        .unwrap()
}
fn window(app: &tauri::App<MockRuntime>, label: &str) -> WebviewWindow<MockRuntime> {
    WebviewWindowBuilder::new(app, label, Default::default())
        .build()
        .unwrap()
}
const OWN_PAGE: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};
fn invoke(
    window: &WebviewWindow<MockRuntime>,
    page: &str,
    command: &str,
    input: Value,
) -> Result<Value, Value> {
    let request = InvokeRequest {
        cmd: command.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: page.parse().unwrap(),
        body: InvokeBody::Json(input),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request).map(|body| body.deserialize().unwrap())
}

#[test]
fn the_page_reaches_its_commands_and_nothing_else() {
    let app = app();
    let main = window(&app, "main");

    let view = invoke(&main, OWN_PAGE, "get_view", json!({})).unwrap();
    assert_eq!(view["state"], "unconfigured");
    let outcome = invoke(
        &main,
        OWN_PAGE,
        "request_import",
        json!({ "generation": 0 }),
    );
    assert_eq!(outcome, Ok(json!("unavailable")));
    let review = json!({ "generation": 0, "requestId": "0a".repeat(16) });
    let outcome = invoke(&main, OWN_PAGE, "request_review", review);
    assert_eq!(outcome, Ok(json!("stale")));

    for (command, input) in [
        // Commands of the wallet that must never exist for the page.
        ("approve", json!({})),
        ("read_credentials", json!({})),
        // Parts of Tauri that are not in the app at all.
        ("plugin:shell|execute", json!({ "program": "id" })),
        ("plugin:fs|read_text_file", json!({ "path": "/etc/passwd" })),
        (
            "plugin:opener|open_url",
            json!({ "url": "https://example.com" }),
        ),
        // Parts of Tauri that are in the app, without a permission.
        (
            "plugin:event|emit",
            json!({ "event": "view", "payload": {} }),
        ),
        (
            "plugin:window|create",
            json!({ "options": { "label": "second" } }),
        ),
        (
            "plugin:webview|create_webview_window",
            json!({ "options": { "label": "second" } }),
        ),
        ("plugin:path|resolve_directory", json!({ "directory": 21 })),
        ("plugin:window|set_always_on_top", json!({ "value": true })),
    ] {
        let answer = invoke(&main, OWN_PAGE, command, input);
        let text = answer.expect_err(command).to_string();
        assert!(
            text.contains("not allowed") || text.contains("not found"),
            "{text}"
        );
    }
}

#[test]
fn another_window_or_page_reaches_nothing() {
    let app = app();
    for label in ["second", "consent-1"] {
        let window = window(&app, label);
        for page in [OWN_PAGE, "consent://localhost/"] {
            assert!(invoke(&window, page, "get_view", json!({})).is_err());
        }
    }
    let main = window(&app, "main");
    assert!(invoke(&main, "https://example.com", "get_view", json!({})).is_err());
}

/// The lists above are examples. This is the whole list, so that a new permission is seen in the review.
#[test]
fn the_permissions_are_exactly_these() {
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities");
    let files: Vec<_> = std::fs::read_dir(folder)
        .unwrap()
        .map(|file| file.unwrap().path())
        .collect();
    assert_eq!(files.len(), 1);
    let capability: Value = serde_json::from_slice(&std::fs::read(&files[0]).unwrap()).unwrap();
    assert_eq!(capability.get("remote"), None);
    assert_eq!(capability["windows"], json!(["main"]));
    assert_eq!(
        capability["permissions"],
        json!([
            "allow-get-view",
            "allow-request-import",
            "allow-request-review",
            "allow-quit",
            "core:event:allow-listen",
            "core:event:allow-unlisten"
        ])
    );
}
