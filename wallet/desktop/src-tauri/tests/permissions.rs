//! What the page can reach with the real configuration of the app: `tauri.conf.json`, `capabilities/` and the commands.

use serde_json::{Value, json};
use tauri::{
    WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};
use youknow_wallet_approval::NoOwnerCheck;
use youknow_wallet_desktop::*;

struct Nobody;
impl Window for Nobody {
    fn show(&self) {}
    fn update(&self, _: Option<&View>) {}
}

impl ConsentScreen for Nobody {
    fn announce(&self, _: Option<PendingRequest>) {}
    fn open(&self, _: Serial) {}
    fn close(&self, _: Serial) {}
}

fn app() -> tauri::App<MockRuntime> {
    let home = tempfile::tempdir().unwrap();
    let settings = Settings::load(home.path()).unwrap();
    with_commands(mock_builder())
        .manage(Desk::new(settings, Box::new(Nobody), Parts::absent()))
        .manage(ConsentDesk::new(
            || 0,
            Box::new(NoOwnerCheck),
            Box::new(Nobody),
        ))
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

    // The wallet service does not run in this test.
    assert_eq!(
        invoke(&main, OWN_PAGE, "get_view", json!({})),
        Ok(Value::Null)
    );
    let act = |action: Value| json!({ "generation": 0, "action": action });
    let import = act(json!({ "kind": "import" }));
    assert_eq!(
        invoke(&main, OWN_PAGE, "act", import),
        Ok(json!("unavailable"))
    );
    for wrong in [
        json!({ "kind": "import", "path": "/tmp/key.json" }),
        json!({ "kind": "approve", "requestId": "0a".repeat(16) }),
        json!({ "kind": "choose_address", "address": "0x1" }),
    ] {
        assert!(invoke(&main, OWN_PAGE, "act", act(wrong)).is_err());
    }
    let review = json!({ "generation": 0, "requestId": "0a".repeat(16) });
    let outcome = invoke(&main, OWN_PAGE, "request_review", review);
    assert_eq!(outcome, Ok(json!("stale")));

    // The page can choose one of the changes that it was shown, and never say what is written.
    let unknown = json!({ "id": "0a".repeat(16) });
    assert_eq!(
        invoke(&main, OWN_PAGE, "connect_client", unknown),
        Ok(json!("stale"))
    );
    let text = json!({ "entry": "[mcp_servers.other]" });
    assert!(invoke(&main, OWN_PAGE, "connect_client", text).is_err());
    // This build cannot look for clients, and does not say that there is none.
    assert_eq!(
        invoke(&main, OWN_PAGE, "find_clients", json!({})),
        Err(json!("internal"))
    );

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
            "allow-act",
            "allow-request-review",
            "allow-find-clients",
            "allow-connect-client",
            "allow-quit",
            "core:event:allow-listen",
            "core:event:allow-unlisten"
        ])
    );
}
