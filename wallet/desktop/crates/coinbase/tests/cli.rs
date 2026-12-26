//! Runs `wallet/tests/provider/stub-cdp.mjs` in place of the CLI. Needs Node 26 on the PATH: older ones do not know the
//! permission for the network.

use std::fs;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use youknow_wallet_coinbase::{ApiKey, Cli, CliError, Release, Session, Signing};

const KEY: ApiKey<'_> = ApiKey {
    id: b"MARKER-KEY-ID",
    secret: b"MARKER-KEY-SECRET",
};
const LIST: &str = r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"cdp_evm_accounts_list","arguments":{}}}"#;

struct Installed {
    folder: TempDir,
    cli: Cli,
}

fn install(scenario: &Value) -> Installed {
    let folder = TempDir::new().unwrap();
    let mut release = Release {
        version: "2.0.182".into(),
        files: Default::default(),
    };
    fs::create_dir(folder.path().join("dist")).unwrap();
    for (name, content) in [
        ("package.json", r#"{"type":"module"}"#.to_owned()),
        (
            "dist/index.js",
            include_str!("../../../../tests/provider/stub-cdp.mjs").to_owned(),
        ),
        ("dist/scenario.json", scenario.to_string()),
    ] {
        fs::write(folder.path().join(name), &content).unwrap();
        let hash = Sha256::digest(&content);
        let hash = hash.iter().map(|byte| format!("{byte:02x}")).collect();
        release.files.insert(name.into(), hash);
    }
    let mut cli = Cli::new(node(), folder.path().to_owned());
    cli.release = release;
    Installed { folder, cli }
}

fn node() -> PathBuf {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    std::env::split_paths(&std::env::var_os("PATH").unwrap())
        .map(|folder| folder.join(name))
        .find(|path| path.is_file())
        .expect("node is not on the PATH")
}

fn open(installed: &Installed) -> Session {
    installed.cli.open_for_reading(KEY).unwrap()
}

/// How the stub misbehaves when it is asked for the accounts.
fn faulty(fault: Value) -> Installed {
    install(&json!({ "faults": { "cdp_evm_accounts_list": fault } }))
}

#[tokio::test]
async fn starts_with_a_new_environment_and_without_rights_on_this_computer() {
    let address = format!("0x{}", "b1".repeat(20));
    let installed = install(&json!({ "probe": address }));
    let mut session = open(&installed);
    let answer = session.exchange(LIST).await.unwrap().unwrap();
    // The stub names the first thing that is wrong. The Wallet Secret would be one.
    assert!(answer.contains(r#"\"name\":\"clean\""#), "{answer}");
    // The next question goes to the same process.
    assert_eq!(session.exchange(LIST).await.unwrap().unwrap(), answer);
    session.close().await;
}

#[tokio::test]
async fn refuses_a_request_without_ending_the_session() {
    let installed = install(&json!({ "accounts": [[]] }));
    let mut session = open(&installed);
    let sign = LIST.replace("accounts_list", "accounts_sign_hash");
    assert_eq!(session.exchange(&sign).await, Err(CliError::Refused));
    let notification = r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;
    assert_eq!(session.exchange(notification).await, Ok(None));
    assert!(session.exchange(LIST).await.unwrap().is_some());
}

#[tokio::test]
async fn ends_a_cli_that_breaks() {
    for (fault, expected) in [
        (json!({ "kind": "exit", "code": 0 }), CliError::Exited),
        (json!({ "kind": "exit", "code": 3 }), CliError::Exited),
        (json!({ "kind": "flood" }), CliError::Malformed),
        (
            json!({ "kind": "bytes", "hex": "7bff7d0a" }),
            CliError::Malformed,
        ),
        (
            json!({ "kind": "error", "text": "a MARKER-KEY-SECRET comes back" }),
            CliError::Malformed,
        ),
    ] {
        let installed = faulty(fault.clone());
        let mut session = open(&installed);
        assert_eq!(session.exchange(LIST).await, Err(expected), "{fault}");
        assert_eq!(session.exchange(LIST).await, Err(CliError::Exited));
    }
}

#[tokio::test]
async fn ends_a_cli_that_does_not_answer() {
    let mut installed = faulty(json!({ "kind": "hang" }));
    installed.cli.answer_timeout = Duration::from_millis(500);
    let mut session = open(&installed);
    assert_eq!(session.exchange(LIST).await, Err(CliError::Timeout));

    installed.cli.answer_timeout = Duration::from_secs(60);
    installed.cli.session_timeout = Duration::from_millis(500);
    let mut session = open(&installed);
    assert_eq!(session.exchange(LIST).await, Err(CliError::Timeout));
}

#[tokio::test]
async fn a_cancelled_question_ends_the_session() {
    let installed = faulty(json!({ "kind": "hang" }));
    let mut session = open(&installed);
    let started = Instant::now();
    let cancelled = tokio::time::timeout(Duration::from_millis(300), session.exchange(LIST)).await;
    assert!(cancelled.is_err());
    assert_eq!(session.exchange(LIST).await, Err(CliError::Exited));
    session.close().await;
    assert!(started.elapsed() < Duration::from_secs(5));
}

#[tokio::test]
async fn starts_only_the_pinned_files() {
    let refusal = |cli: &Cli| cli.open_for_reading(KEY).err();
    let changed = install(&json!({}));
    fs::write(changed.folder.path().join("dist/index.js"), "").unwrap();
    assert_eq!(refusal(&changed.cli), Some(CliError::ArtifactMismatch));

    let missing = install(&json!({}));
    fs::remove_file(missing.folder.path().join("package.json")).unwrap();
    assert_eq!(refusal(&missing.cli), Some(CliError::ArtifactMismatch));

    let configured = install(&json!({}));
    fs::create_dir(configured.folder.path().join("no-config")).unwrap();
    assert_eq!(refusal(&configured.cli), Some(CliError::ArtifactMismatch));

    let mut relative = install(&json!({})).cli;
    relative.package = "dist".into();
    assert_eq!(refusal(&relative), Some(CliError::ArtifactMismatch));

    let mut unpinned = install(&json!({}));
    unpinned.cli.release = Release::pinned();
    assert_eq!(refusal(&unpinned.cli), Some(CliError::ArtifactMismatch));
}

#[tokio::test]
async fn needs_an_installed_node_and_a_key_that_is_text() {
    let mut installed = install(&json!({}));
    for secret in [&b""[..], b"a\0b", b"\xff"] {
        let key = ApiKey { id: b"id", secret };
        let refused = installed.cli.open_for_reading(key).err();
        assert_eq!(refused, Some(CliError::NotStarted));
    }
    for node in [PathBuf::from("node"), installed.folder.path().join("node")] {
        installed.cli.node = node;
        let refused = installed.cli.open_for_reading(KEY).err();
        assert_eq!(refused, Some(CliError::NotStarted));
    }
}

const SIGN: &str = "cdp_evm_accounts_sign_message";

fn message(text: &str) -> Value {
    json!({ "address": format!("0x{}", "b1".repeat(20)), "message": text })
}

fn call(tool: &str, arguments: &Value) -> String {
    let params = json!({ "name": tool, "arguments": arguments });
    json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": params }).to_string()
}

fn open_signer(installed: &Installed, tool: &str) -> Result<Session, CliError> {
    let signing = Signing {
        wallet_secret: b"MARKER-WALLET-SECRET",
        tool,
        arguments: &message("approved"),
    };
    installed.cli.open_for_signing(KEY, signing)
}

#[tokio::test]
async fn signs_the_approved_call_and_ends() {
    let installed = install(&json!({ "signs": true, "signature": "0x51" }));
    let mut session = open_signer(&installed, SIGN).unwrap();
    let answer = session.exchange(&call(SIGN, &message("approved"))).await;
    let answer = answer.unwrap().unwrap();
    assert!(answer.contains("0x51"), "{answer}");
    assert!(answer.contains(r#"\"start\":\"clean\""#), "{answer}");
    let again = session.exchange(&call(SIGN, &message("approved"))).await;
    assert_eq!(again, Err(CliError::Exited));
}

#[tokio::test]
async fn a_changed_call_signs_nothing() {
    for wrong in [
        call(SIGN, &message("changed")),
        call("cdp_evm_accounts_sign_hash", &message("approved")),
        LIST.to_owned(),
    ] {
        let installed = install(&json!({ "signs": true, "signature": "0x51" }));
        let mut session = open_signer(&installed, SIGN).unwrap();
        assert_eq!(session.exchange(&wrong).await, Err(CliError::Refused));
        let right = session.exchange(&call(SIGN, &message("approved"))).await;
        assert_eq!(right, Err(CliError::Exited));
    }
}

#[tokio::test]
async fn gives_the_wallet_secret_to_no_other_tool_and_never_back() {
    let fault = json!({ "kind": "error", "text": "a MARKER-WALLET-SECRET comes back" });
    let installed = install(&json!({ "faults": { SIGN: fault } }));
    for tool in ["cdp_evm_accounts_sign_hash", "cdp_evm_accounts_list"] {
        let refused = open_signer(&installed, tool).err();
        assert_eq!(refused, Some(CliError::Refused));
    }
    let mut session = open_signer(&installed, SIGN).unwrap();
    let answer = session.exchange(&call(SIGN, &message("approved"))).await;
    assert_eq!(answer, Err(CliError::Malformed));
}
