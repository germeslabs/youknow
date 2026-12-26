//! Registers a stand-in server with the real Codex and Claude Code, in a temporary home. Needs Node and the programs:
//! `CODEX_BIN=… CLAUDE_BIN=… cargo test -p youknow-registration --test real_clients -- --ignored`
//! `SERVER` can name another server to run with Node, such as the built `wallet/dist/agent.js`.
//! No account is needed: both clients get a model address that refuses connections.
#![cfg(unix)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use tempfile::TempDir;
use youknow_registration::{Client, Launch, Locations, Registrations, find};
use youknow_wallet_ipc::Name;

const NOWHERE: &str = "http://127.0.0.1:9";

struct Setup {
    home: TempDir,
    program: PathBuf,
}

impl Setup {
    fn new(client: Client) -> Self {
        let home = tempfile::Builder::new().prefix("дом é ").tempdir().unwrap();
        let (variable, name) = match client {
            Client::Codex => ("CODEX_BIN", "codex"),
            Client::ClaudeCode => ("CLAUDE_BIN", "claude"),
        };
        let real = std::env::var_os(variable).unwrap_or_else(|| panic!("set {variable}"));
        for folder in ["programs", "work", "You Know", ".codex"] {
            fs::create_dir(home.path().join(folder)).unwrap();
        }
        let program = home.path().join("programs").join(name);
        std::os::unix::fs::symlink(real, &program).unwrap();
        // The registered program writes down what goes in and out of the server.
        let server = std::env::var("SERVER").unwrap_or_else(|_| {
            format!(
                "{}/tests/fixtures/local-server.mjs",
                env!("CARGO_MANIFEST_DIR")
            )
        });
        let script = format!(
            r#"#!/bin/sh
log="$(dirname "$0")/calls.log"
echo "start $*" >> "$log"
tee -a "$log" | node '{server}' "$@" | tee -a "$log"
"#
        );
        let youknow = home.path().join("You Know/youknow");
        fs::write(&youknow, script).unwrap();
        fs::set_permissions(&youknow, fs::Permissions::from_mode(0o755)).unwrap();
        Self { home, program }
    }

    fn run(&self, args: &[&str]) -> String {
        let output = self.home.path().join("output");
        let file = fs::File::create(&output).unwrap();
        let mut child = Command::new(&self.program)
            .args(args)
            .current_dir(self.home.path().join("work"))
            .env_clear()
            .env("PATH", std::env::var_os("PATH").unwrap())
            .env("HOME", self.home.path())
            .env("ANTHROPIC_BASE_URL", NOWHERE)
            .env("ANTHROPIC_API_KEY", "test")
            .stdin(Stdio::null())
            .stdout(file.try_clone().unwrap())
            .stderr(file)
            .spawn()
            .unwrap();
        // A session has no model to talk to, so it ends once the client has read the tools of the server.
        let start = Instant::now();
        while child.try_wait().unwrap().is_none()
            && !(args[0] != "mcp" && self.calls().contains("inputSchema"))
            && start.elapsed() < Duration::from_secs(40)
        {
            thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
        fs::read_to_string(output).unwrap()
    }

    fn calls(&self) -> String {
        fs::read_to_string(self.home.path().join("You Know/calls.log")).unwrap_or_default()
    }
}

fn check(client: Client, prepare: impl Fn(&Setup), session: &[&str]) {
    let setup = Setup::new(client);
    prepare(&setup);
    let mut locations = Locations {
        home: setup.home.path().to_owned(),
        codex_home: None,
        claude_config_dir: None,
        programs: vec![setup.home.path().join("programs")],
    };
    // The launchers from npm start Node by its name.
    locations
        .programs
        .extend(std::env::split_paths(&std::env::var_os("PATH").unwrap()));
    let installation = find(client, &locations).unwrap();
    println!(
        "{client:?} {}",
        installation.version.expect("the client tells its version")
    );
    let launch = Launch::new(&setup.home.path().join("You Know/youknow"), "main", &[]).unwrap();

    let registrations = Registrations::new(setup.home.path().join("registrations.json"));
    let profile = Name::try_from("buyer".to_owned()).unwrap();
    let plan = registrations.plan(&installation, &launch).unwrap();
    registrations.register(&profile, plan).unwrap();
    let listed = setup.run(&["mcp", "list"]);
    assert_eq!(listed.matches("You Know/youknow").count(), 1, "{listed}");

    // Claude Code can start the server for a list too, and only the session counts here.
    let _ = fs::remove_file(setup.home.path().join("You Know/calls.log"));
    let output = setup.run(session);
    let calls = setup.calls();
    assert!(calls.contains("start --profile main"), "{output}");
    // The answer to `tools/list`, so the client got through the handshake.
    for tool in ["get_rules", "list_rounds", "get_round"] {
        assert!(
            calls.contains(&format!("\"name\":\"{tool}\"")),
            "{calls}
{output}"
        );
    }

    registrations.remove_all(&profile).unwrap();
    let listed = setup.run(&["mcp", "list"]);
    assert!(!listed.contains("You Know/youknow"), "{listed}");
}

#[test]
#[ignore = "needs CODEX_BIN"]
fn codex_starts_the_registered_server() {
    let settings = format!(
        "model_provider = \"none\"\n[model_providers.none]\nname = \"none\"\nbase_url = \"{NOWHERE}\"\nwire_api = \"responses\"\nrequest_max_retries = 0\nstream_max_retries = 0\n"
    );
    check(
        Client::Codex,
        |setup| fs::write(setup.home.path().join(".codex/config.toml"), &settings).unwrap(),
        &["exec", "--skip-git-repo-check", "hello"],
    );
}

#[test]
#[ignore = "needs CLAUDE_BIN"]
fn claude_code_starts_the_registered_server() {
    check(Client::ClaudeCode, |_| {}, &["-p", "hello"]);
}
