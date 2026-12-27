//! Every test has a home of its own. The settings of the person who runs the tests are never read or written.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{Value, json};
use tempfile::TempDir;
use youknow_registration::{
    Access, Change, Client, Installation, Launch, Locations, Place, Problem, Receipt, Scope, find,
    plan_registration, plan_removal,
};

struct Home(TempDir);

impl Home {
    fn new() -> Self {
        let home = Self(TempDir::new().unwrap());
        fs::create_dir(home.path(".codex")).unwrap();
        fs::create_dir(home.path("programs")).unwrap();
        home
    }

    fn path(&self, name: &str) -> PathBuf {
        self.0.path().join(name)
    }

    fn settings(&self, client: Client) -> PathBuf {
        self.path(match client {
            Client::Codex => ".codex/config.toml",
            Client::ClaudeCode => ".claude.json",
        })
    }

    fn write(&self, client: Client, text: &str) {
        fs::write(self.settings(client), text).unwrap();
    }

    fn read(&self, client: Client) -> String {
        fs::read_to_string(self.settings(client)).unwrap()
    }

    fn client(&self, client: Client) -> Installation {
        Installation {
            client,
            settings: self.settings(client),
            version: None,
        }
    }

    fn locations(&self) -> Locations {
        Locations {
            home: self.0.path().to_owned(),
            codex_home: None,
            claude_config_dir: None,
            programs: vec![self.path("programs")],
        }
    }

    fn launch(&self, executable: &str) -> Launch {
        let executable = self.path(executable);
        fs::create_dir_all(executable.parent().unwrap()).unwrap();
        program(&executable, "");
        Launch::new(&executable, "main", &[]).unwrap()
    }

    fn register(
        &self,
        client: Client,
        launch: &Launch,
        previous: &[Receipt],
    ) -> Result<Receipt, Problem> {
        let plan = plan_registration(&self.client(client), launch, previous)?;
        plan.apply().map(Option::unwrap)
    }
}

fn program(path: &Path, script: &str) {
    fs::write(path, format!("#!/bin/sh\n{script}\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

fn error<T>(result: Result<T, Problem>) -> Problem {
    match result {
        Ok(_) => panic!("expected a problem"),
        Err(problem) => problem,
    }
}

fn user(server: &str) -> Place {
    Place {
        server: server.to_owned(),
        scope: Scope::User,
    }
}

const CODEX: &str = "\
# My settings
model = \"gpt\"   # the good one

[mcp_servers.docs] # do not touch
command = 'docs'
env = { TOKEN = \"secret-token\" }

[projects.\"/work\"]
trust_level = \"trusted\"
";

const CLAUDE: &str = r#"{
  "numStartups": 12345678901234567890,
  "price": 0.10000000000000000001,
  "mcpServers": {
    "docs": { "command": "docs", "env": { "TOKEN": "secret-token" } }
  },
  "projects": { "/work": { "mcpServers": {}, "allowedTools": [] } }
}
"#;

fn settings_of(client: Client) -> &'static str {
    match client {
        Client::Codex => CODEX,
        Client::ClaudeCode => CLAUDE,
    }
}

#[test]
fn adds_one_entry_and_gives_every_other_byte_back_on_removal() {
    for client in Client::ALL {
        for before in [
            settings_of(client).to_owned(),
            settings_of(client).replace('\n', "\r\n"),
        ] {
            for mark in ["", "\u{feff}"] {
                let home = Home::new();
                let before = format!("{mark}{before}");
                home.write(client, &before);
                let launch = home.launch("App/youknow");

                let plan = plan_registration(&home.client(client), &launch, &[]).unwrap();
                assert_eq!(plan.change(), Change::Add);
                assert_eq!(plan.access(), Access::NoDirectAccessFound);
                assert_eq!(home.read(client), before, "a plan writes nothing");
                let receipt = plan.apply().unwrap().unwrap();

                let after = home.read(client);
                assert_eq!(after.contains("\r\n"), before.contains("\r\n"));
                assert_eq!(after.matches('\n').count(), after.lines().count());
                // The text before the place of the new entry is still there as a whole.
                let kept = before.find("docs").unwrap();
                assert_eq!(after[..kept], before[..kept]);

                assert_eq!(plan_removal(&receipt).unwrap().change(), Change::Remove);
                assert_eq!(plan_removal(&receipt).unwrap().apply().unwrap(), None);
                assert_eq!(home.read(client), before);
                assert_eq!(plan_removal(&receipt).unwrap().change(), Change::Nothing);
            }
        }
    }
}

#[test]
fn writes_what_the_clients_write_themselves() {
    let home = Home::new();
    let launch = home.launch("Приложения мои/You Know é/youknow");
    for client in Client::ALL {
        home.register(client, &launch, &[]).unwrap();
    }

    let claude: Value = serde_json::from_str(&home.read(Client::ClaudeCode)).unwrap();
    assert_eq!(
        claude,
        json!({ "mcpServers": { "youknow": {
            "type": "stdio", "command": launch.command(), "args": ["--profile", "main"], "env": {},
            "alwaysLoad": true
        } } })
    );
    let codex: Value = toml_edit::de::from_str(&home.read(Client::Codex)).unwrap();
    assert_eq!(
        codex,
        json!({ "mcp_servers": { "youknow": { "command": launch.command(), "args": ["--profile", "main"] } } })
    );
    #[cfg(unix)]
    for client in Client::ALL {
        use std::os::unix::fs::PermissionsExt;
        let mode = home
            .settings(client)
            .metadata()
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}

#[test]
fn registers_in_every_layout_of_the_file() {
    let cases = [
        (Client::Codex, ""),
        (Client::Codex, "[mcp_servers]\n"),
        (Client::Codex, "mcp_servers = {}\n"),
        (
            Client::Codex,
            "mcp_servers = { a = { command = \"x\" } }\nmodel = \"gpt\"\n",
        ),
        (Client::Codex, "mcp_servers.a.command = \"x\"\n[tools]\n"),
        (Client::Codex, "model = \"gpt\""),
        (Client::ClaudeCode, "{}"),
        (Client::ClaudeCode, r#"{"a":1}"#),
        (Client::ClaudeCode, r#"{"mcpServers":{},"a":"}"}"#),
        (
            Client::ClaudeCode,
            r#"{"mcpServers" : { "a" : {"command":"x"} } }"#,
        ),
    ];
    for (client, before) in cases {
        let home = Home::new();
        home.write(client, before);
        let launch = home.launch("youknow");
        let receipt = home.register(client, &launch, &[]).unwrap();
        let again = plan_registration(&home.client(client), &launch, &[]).unwrap();
        assert_eq!(again.change(), Change::Nothing, "{before}");
        plan_removal(&receipt).unwrap().apply().unwrap();
        // The file is still valid and has no entry of ours.
        let empty = plan_registration(&home.client(client), &launch, &[]).unwrap();
        assert_eq!(empty.change(), Change::Add, "{before}");
    }
}

#[test]
fn removes_the_entry_from_any_place_among_others() {
    let launch_text = |command: &str| {
        format!(
            r#"{{"command":{},"args":["--profile","main"]}}"#,
            json!(command)
        )
    };
    for order in [
        ["youknow", "a", "b"],
        ["a", "youknow", "b"],
        ["a", "b", "youknow"],
    ] {
        let home = Home::new();
        let launch = home.launch("youknow");
        let servers = order.map(|name| match name {
            "youknow" => format!("\"youknow\": {}", launch_text(launch.command())),
            // A name that needs escapes, and the characters that separate members.
            name => format!(r#""{name}\", :" : {{ "command": "x,\"}}" }}"#),
        });
        home.write(
            Client::ClaudeCode,
            &format!("{{ \"mcpServers\": {{ {} }} }}", servers.join(" , ")),
        );
        let mut expected: Value = serde_json::from_str(&home.read(Client::ClaudeCode)).unwrap();
        expected["mcpServers"]
            .as_object_mut()
            .unwrap()
            .remove("youknow");

        // An entry that is already exactly right is taken over, for example after a lost receipt.
        let receipt = home.register(Client::ClaudeCode, &launch, &[]).unwrap();
        plan_removal(&receipt).unwrap().apply().unwrap();
        let after: Value = serde_json::from_str(&home.read(Client::ClaudeCode)).unwrap();
        assert_eq!(after, expected);
    }
}

/// For the parser a comment belongs to the table below it, so these would go with our entry.
#[test]
fn a_removal_keeps_the_comments_of_the_user() {
    let ours = "[mcp_servers.youknow]\ncommand = COMMAND\nargs = [\"--profile\", \"main\"]\n";
    let off = "# [mcp_servers.docs]\n# command = 'docs'\n";
    for (before, after) in [
        // The user switched off the server above ours.
        (
            format!("model = \"gpt\"\n\n{off}\n{ours}"),
            format!("model = \"gpt\"\n\n{off}"),
        ),
        (format!("{off}\n{ours}"), off.to_owned()),
        (
            format!("a = 1\n\n{off}\n{ours}\n# work\n[projects.\"/w\"]\nb = 1\n# end\n"),
            format!("a = 1\n\n{off}\n# work\n[projects.\"/w\"]\nb = 1\n# end\n"),
        ),
        // The next header is an array, and the one of our own subtable does not count.
        (
            format!("{off}{ours}# mine\nenabled = true\n\n# more\n[mcp_servers.youknow.tools.x]\na = 1\n\n[[hooks]]\nb = 1\n"),
            format!("{off}# mine\n\n# more\n\n[[hooks]]\nb = 1\n"),
        ),
        // One line in a table with all servers.
        (
            "[mcp_servers]\n# first\nyouknow = { command = COMMAND, args = [\"--profile\", \"main\"] }\n# second\ndocs = { command = 'docs' }\n".to_owned(),
            "[mcp_servers]\n# first\n# second\ndocs = { command = 'docs' }\n".to_owned(),
        ),
        (
            "[mcp_servers]\ndocs = { command = 'docs' }\n# last\nyouknow = { command = COMMAND, args = [\"--profile\", \"main\"] }\n\n[x]\na = 1\n".to_owned(),
            "[mcp_servers]\ndocs = { command = 'docs' }\n# last\n\n[x]\na = 1\n".to_owned(),
        ),
    ] {
        for end in ["\n", "\r\n"] {
            let home = Home::new();
            let launch = home.launch("youknow");
            let command = json!(launch.command()).to_string();
            let text = before.replace("COMMAND", &command).replace('\n', end);
            home.write(Client::Codex, &text);
            // The entry is already right, so this only gives the receipt.
            let receipt = home.register(Client::Codex, &launch, &[]).unwrap();
            assert_eq!(home.read(Client::Codex), text);
            plan_removal(&receipt).unwrap().apply().unwrap();
            assert_eq!(home.read(Client::Codex), after.replace('\n', end));
        }
    }
}

#[test]
fn keeps_line_ends_that_are_not_all_the_same() {
    for client in Client::ALL {
        let home = Home::new();
        // Each second line ends in another way.
        let before: String = settings_of(client)
            .lines()
            .enumerate()
            .map(|(index, line)| format!("{line}{}", ["\n", "\r\n"][index % 2]))
            .collect();
        home.write(client, &before);
        let receipt = home.register(client, &home.launch("youknow"), &[]).unwrap();
        let after = home.read(client);
        let lost: Vec<_> = before
            .split_inclusive('\n')
            .filter(|line| !after.contains(line))
            .collect();
        // JSON needs a comma behind the server above ours.
        assert!(
            lost.len() <= usize::from(client == Client::ClaudeCode),
            "{lost:?}"
        );
        plan_removal(&receipt).unwrap().apply().unwrap();
        assert_eq!(home.read(client), before);
    }
}

#[test]
fn makes_the_settings_folder_that_a_client_was_told_to_use() {
    for client in Client::ALL {
        let home = Home::new();
        let mut installation = home.client(client);
        installation.settings = home.path("new/folder/settings");
        let plan = plan_registration(&installation, &home.launch("youknow"), &[]).unwrap();
        let receipt = plan.apply().unwrap().unwrap();
        assert!(installation.settings.is_file());
        plan_removal(&receipt).unwrap().apply().unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |name| fs::metadata(home.path(name)).unwrap().permissions().mode();
            assert_eq!(mode("new") & 0o777, 0o700);
            assert_eq!(mode("new/folder") & 0o777, 0o700);
        }
    }
}

/// Only root, or a member of a second group, can make such a file.
#[cfg(unix)]
#[test]
fn keeps_the_group_of_the_file() {
    use std::os::unix::fs::{MetadataExt, chown};
    let home = Home::new();
    let settings = home.settings(Client::Codex);
    home.write(Client::Codex, CODEX);
    let own = fs::metadata(&settings).unwrap().gid();
    if chown(&settings, None, Some(own + 1)).is_err() {
        return;
    }
    home.register(Client::Codex, &home.launch("youknow"), &[])
        .unwrap();
    assert_eq!(fs::metadata(&settings).unwrap().gid(), own + 1);
}

#[test]
fn repeating_the_setup_changes_nothing() {
    for client in Client::ALL {
        let home = Home::new();
        home.write(client, settings_of(client));
        let launch = home.launch("youknow");
        let first = home.register(client, &launch, &[]).unwrap();
        let text = home.read(client);
        let modified = home
            .settings(client)
            .metadata()
            .unwrap()
            .modified()
            .unwrap();
        std::thread::sleep(Duration::from_millis(20));

        assert_eq!(
            home.register(client, &launch, std::slice::from_ref(&first))
                .unwrap(),
            first
        );
        assert_eq!(home.read(client), text);
        let later = home
            .settings(client)
            .metadata()
            .unwrap()
            .modified()
            .unwrap();
        assert_eq!(later, modified);
    }
}

#[test]
fn upgrades_older_claude_entries_once_and_keeps_an_explicit_choice() {
    let client = Client::ClaudeCode;
    let home = Home::new();
    let launch = home.launch("youknow");
    let receipt = home.register(client, &launch, &[]).unwrap();
    let previous = std::slice::from_ref(&receipt);
    let mut settings: Value = serde_json::from_str(&home.read(client)).unwrap();
    let entry = settings["mcpServers"]["youknow"].as_object_mut().unwrap();
    entry.remove("alwaysLoad");
    entry.insert("timeout".into(), json!(90));
    home.write(client, &settings.to_string());

    let plan = plan_registration(&home.client(client), &launch, previous).unwrap();
    assert_eq!(plan.change(), Change::Update);
    assert_eq!(home.read(client), settings.to_string());
    plan.apply().unwrap();
    settings["mcpServers"]["youknow"]["alwaysLoad"] = json!(true);
    assert_eq!(
        serde_json::from_str::<Value>(&home.read(client)).unwrap(),
        settings
    );

    for enabled in [true, false] {
        settings["mcpServers"]["youknow"]["alwaysLoad"] = json!(enabled);
        home.write(client, &settings.to_string());
        let plan = plan_registration(&home.client(client), &launch, previous).unwrap();
        assert_eq!(plan.change(), Change::Nothing);
        plan.apply().unwrap();
        assert_eq!(home.read(client), settings.to_string());
    }
}

#[test]
fn follows_a_moved_executable_and_a_new_profile_only_with_the_receipt() {
    for client in Client::ALL {
        let home = Home::new();
        home.write(client, settings_of(client));
        let old = home
            .register(client, &home.launch("old-place/youknow"), &[])
            .unwrap();
        // A time limit that the user set stays.
        let text = home.read(client);
        let text = match client {
            Client::Codex => format!("{text}tool_timeout_sec = 90 # slow\n").replacen(
                "\"main\"]\n",
                "\"main\"] # ours\n",
                1,
            ),
            Client::ClaudeCode => text.replace(
                "\"type\": \"stdio\",",
                "\"type\": \"stdio\", \"timeout\": 90,",
            ),
        };
        assert_ne!(text, home.read(client));
        home.write(client, &text);
        let moved = home.launch("new-place/youknow");

        let problem = error(plan_registration(&home.client(client), &moved, &[]));
        assert!(matches!(problem, Problem::NameTaken(place) if place == user("youknow")));

        // The update and the removal work although the old executable is gone.
        fs::remove_dir_all(home.path("old-place")).unwrap();
        let plan =
            plan_registration(&home.client(client), &moved, std::slice::from_ref(&old)).unwrap();
        assert_eq!(plan.change(), Change::Update);
        let receipt = plan.apply().unwrap().unwrap();
        assert_eq!(home.read(client), text.replace("old-place", "new-place"));

        let second = Launch::new(&home.path("new-place/youknow"), "second", &[]).unwrap();
        let receipt = home
            .register(client, &second, std::slice::from_ref(&receipt))
            .unwrap();
        assert!(home.read(client).contains("second"));

        // An old receipt does not remove an entry that belongs to a later registration.
        assert!(matches!(error(plan_removal(&old)), Problem::NameTaken(_)));
        fs::remove_dir_all(home.path("new-place")).unwrap();
        plan_removal(&receipt).unwrap().apply().unwrap();
        assert!(!home.read(client).contains("youknow"));
    }
}

#[test]
fn keeps_an_entry_that_somebody_changed() {
    let additions = [
        (
            Client::Codex,
            "env = { YOUKNOW_URL = \"https://example.com\" }\n",
        ),
        (Client::Codex, "cwd = \"/tmp\"\n"),
        (Client::Codex, "something_new = true\n"),
        (
            Client::ClaudeCode,
            "\"env\": {\"NODE_OPTIONS\": \"--require x\"}",
        ),
    ];
    for (client, addition) in additions {
        let home = Home::new();
        let launch = home.launch("youknow");
        let receipt = home.register(client, &launch, &[]).unwrap();
        let text = match client {
            Client::Codex => home.read(client) + addition,
            Client::ClaudeCode => home.read(client).replace("\"env\": {}", addition),
        };
        home.write(client, &text);

        let problem = error(plan_registration(
            &home.client(client),
            &launch,
            std::slice::from_ref(&receipt),
        ));
        assert!(matches!(problem, Problem::NameTaken(_)), "{addition}");
        assert!(matches!(error(plan_removal(&receipt)), Problem::Altered(_)));
        assert_eq!(home.read(client), text);
    }
}

#[test]
fn does_not_connect_the_market_twice() {
    let project = |path: &str, server: &str| Place {
        server: server.to_owned(),
        scope: Scope::Project(path.to_owned()),
    };
    // The command from our README registers the remote server under the same name.
    let taken = [
        (
            Client::Codex,
            "[mcp_servers.youknow]\nurl = \"https://app.youknow.markets/api/mcp\"\n",
        ),
        (
            Client::ClaudeCode,
            r#"{"mcpServers":{"youknow":{"type":"http","url":"https://app.youknow.markets/api/mcp"}}}"#,
        ),
        (
            Client::ClaudeCode,
            r#"{"mcpServers":{"youknow":{"command":"something-else"}}}"#,
        ),
    ];
    for (client, text) in taken {
        let home = Home::new();
        home.write(client, text);
        let problem = error(plan_registration(
            &home.client(client),
            &home.launch("youknow"),
            &[],
        ));
        assert!(matches!(problem, Problem::NameTaken(place) if place == user("youknow")));
        assert_eq!(home.read(client), text);
    }

    let connected = [
        (
            Client::Codex,
            "[mcp_servers.market]\nurl = \"https://APP.youknow.markets/api/mcp\"\n",
            user("market"),
        ),
        (
            Client::Codex,
            "[mcp_servers.m]\ncommand = \"npx\"\nargs = [\"mcp-remote\", \"https://app.youknow.markets/api/mcp\"]\n",
            user("m"),
        ),
        (
            Client::Codex,
            "[mcp_servers.second]\ncommand = 'C:\\Old\\YouKnow.exe'\n",
            user("second"),
        ),
        (
            Client::ClaudeCode,
            r#"{"projects":{"/a b":{"mcpServers":{"youknow":{"command":"x"}}}}}"#,
            project("/a b", "youknow"),
        ),
        (
            Client::ClaudeCode,
            r#"{"projects":{"/p":{"mcpServers":{"m":{"url":"https://app.youknow.markets/api/mcp"}}}}}"#,
            project("/p", "m"),
        ),
    ];
    for (client, text, expected) in connected {
        let home = Home::new();
        home.write(client, text);
        let problem = error(plan_registration(
            &home.client(client),
            &home.launch("youknow"),
            &[],
        ));
        assert!(
            matches!(problem, Problem::AlreadyConnected(places) if places == [expected]),
            "{text}"
        );
        assert_eq!(home.read(client), text);
    }
}

#[test]
fn leaves_direct_wallet_access_and_allows_only_public_reads() {
    let direct = [
        (
            Client::Codex,
            "[mcp_servers.w]\ncommand = \"cdp\"\nargs = [\"mcp\"]\n",
        ),
        (
            Client::Codex,
            "[mcp_servers.w]\ncommand = \"npx\"\nargs = [\"-y\", \"@coinbase/cdp-cli@2.0.182\", \"mcp\"]\n",
        ),
        (
            Client::Codex,
            "[mcp_servers.w]\ncommand = \"sh\"\nargs = [\"-c\", \"exec /opt/bin/cdp mcp\"]\n",
        ),
        (
            Client::Codex,
            "[mcp_servers.w]\ncommand = \"x\"\nenv_vars = [\"CDP_WALLET_SECRET\"]\n",
        ),
        (
            Client::Codex,
            "[mcp_servers.w]\ncommand = \"x\"\nenv = { CDP_KEY_ID = \"a\", CDP_KEY_SECRET = \"secret-token\" }\n",
        ),
        (
            Client::ClaudeCode,
            r#"{"mcpServers":{"w":{"command":"C:\\npm\\cdp.cmd","args":["mcp"]}}}"#,
        ),
        (
            Client::ClaudeCode,
            r#"{"mcpServers":{"w":{"command":"x","env":{"CDP_API_KEY_SECRET":"secret-token"}}}}"#,
        ),
    ];
    for (client, text) in direct {
        let home = Home::new();
        home.write(client, text);
        let plan = plan_registration(&home.client(client), &home.launch("youknow"), &[]).unwrap();
        assert_eq!(
            plan.access(),
            Access::PublicReadsOnly(vec![user("w")]),
            "{text}"
        );
        assert!(!plan.preview().contains("secret-token"));
        plan.apply().unwrap();
        let after = home.read(client);
        // Only whitespace and our entry are new.
        match client {
            Client::Codex => assert!(after.starts_with(text)),
            Client::ClaudeCode => {
                let (before, after): (Value, Value) = (
                    serde_json::from_str(text).unwrap(),
                    serde_json::from_str(&after).unwrap(),
                );
                assert_eq!(before["mcpServers"]["w"], after["mcpServers"]["w"]);
            }
        }
    }

    // The DevTools protocol of Chrome has the same short name.
    let home = Home::new();
    home.write(
        Client::Codex,
        "[mcp_servers.browser]\ncommand = \"browser-mcp\"\nargs = [\"--cdp\", \"9222\"]\n",
    );
    let plan =
        plan_registration(&home.client(Client::Codex), &home.launch("youknow"), &[]).unwrap();
    assert_eq!(plan.access(), Access::NoDirectAccessFound);
}

#[test]
fn keeps_malformed_settings_and_does_not_quote_them() {
    let malformed: [(Client, &[u8]); 8] = [
        (Client::Codex, b"token = \"secret-token\" oops"),
        (Client::Codex, b"mcp_servers = \"secret-token\""),
        (Client::Codex, b"name = \"\xff\""),
        (Client::ClaudeCode, b"{\"token\": \"secret-token\""),
        (Client::ClaudeCode, b""),
        (Client::ClaudeCode, b"[]"),
        (Client::ClaudeCode, b"{\"mcpServers\": []}"),
        // Which of the two counts depends on the reader.
        (
            Client::ClaudeCode,
            b"{\"mcpServers\": {}, \"mcpServers\": {\"youknow\": {}}}",
        ),
    ];
    for (client, bytes) in malformed {
        let home = Home::new();
        fs::write(home.settings(client), bytes).unwrap();
        let problem = error(plan_registration(
            &home.client(client),
            &home.launch("youknow"),
            &[],
        ));
        assert!(matches!(problem, Problem::MalformedSettings));
        assert!(!format!("{problem} {problem:?}").contains("secret-token"));
        assert_eq!(fs::read(home.settings(client)).unwrap(), bytes);
    }
}

#[test]
fn one_client_can_fail_while_the_other_succeeds() {
    let home = Home::new();
    home.write(Client::Codex, "broken");
    let launch = home.launch("youknow");
    let results = Client::ALL.map(|client| home.register(client, &launch, &[]));
    assert!(matches!(results, [Err(Problem::MalformedSettings), Ok(_)]));
    assert_eq!(home.read(Client::Codex), "broken");
}

#[test]
fn keeps_an_edit_between_the_preview_and_the_write() {
    for client in Client::ALL {
        let home = Home::new();
        home.write(client, settings_of(client));
        let launch = home.launch("youknow");

        // Claude Code writes its file all the time. An unrelated edit must neither be lost nor stop the setup.
        let plan = plan_registration(&home.client(client), &launch, &[]).unwrap();
        let edited = settings_of(client).replace("docs", "manuals");
        home.write(client, &edited);
        let receipt = plan.apply().unwrap().unwrap();
        assert!(home.read(client).contains("manuals"));
        plan_removal(&receipt).unwrap().apply().unwrap();
        assert_eq!(home.read(client), edited);

        // The approved change would now overwrite somebody's entry, or hide a new conflict.
        for (name, command) in [("youknow", "theirs"), ("wallet", "cdp-cli")] {
            home.write(client, settings_of(client));
            let plan = plan_registration(&home.client(client), &launch, &[]).unwrap();
            let edited = match client {
                Client::Codex => format!("{CODEX}[mcp_servers.{name}]\ncommand = \"{command}\"\n"),
                Client::ClaudeCode => CLAUDE.replace(
                    "\"docs\":",
                    &format!("\"{name}\": {{ \"command\": \"{command}\" }}, \"docs\":"),
                ),
            };
            home.write(client, &edited);
            assert!(matches!(error(plan.apply()), Problem::ChangedSincePreview));
            assert_eq!(home.read(client), edited);
        }
    }
}

#[test]
fn waits_for_the_lock_of_claude_code() {
    let home = Home::new();
    home.write(Client::ClaudeCode, CLAUDE);
    let launch = home.launch("youknow");
    let lock = home.path(".claude.json.lock");

    fs::create_dir(&lock).unwrap();
    let release = std::thread::spawn({
        let lock = lock.clone();
        move || {
            std::thread::sleep(Duration::from_millis(200));
            fs::remove_dir(lock).unwrap();
        }
    });
    home.register(Client::ClaudeCode, &launch, &[]).unwrap();
    release.join().unwrap();
    assert!(!lock.exists());
}

#[cfg(unix)]
#[test]
fn takes_over_a_lock_that_a_crash_left_behind() {
    let home = Home::new();
    home.write(Client::ClaudeCode, CLAUDE);
    let lock = home.path(".claude.json.lock");
    fs::create_dir(&lock).unwrap();
    let old = std::time::SystemTime::now() - Duration::from_secs(60);
    fs::File::open(&lock).unwrap().set_modified(old).unwrap();
    home.register(Client::ClaudeCode, &home.launch("youknow"), &[])
        .unwrap();
    assert!(!lock.exists());
}

#[test]
fn refuses_read_only_settings() {
    for client in Client::ALL {
        let home = Home::new();
        home.write(client, settings_of(client));
        let settings = home.settings(client);
        let mut permissions = settings.metadata().unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&settings, permissions).unwrap();

        let problem = error(home.register(client, &home.launch("youknow"), &[]));
        assert!(matches!(problem, Problem::PermissionDenied));
        assert_eq!(home.read(client), settings_of(client));
        let left = fs::read_dir(settings.parent().unwrap()).unwrap();
        let names: Vec<_> = left
            .map(|file| file.unwrap().file_name().into_string().unwrap())
            .collect();
        assert!(
            !names
                .iter()
                .any(|name| name.starts_with(".youknow-") || name.ends_with(".lock")),
            "{names:?}"
        );
    }
}

#[cfg(unix)]
#[test]
fn keeps_the_link_and_the_mode_of_linked_settings() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let home = Home::new();
    fs::create_dir(home.path("dotfiles")).unwrap();
    let target = home.path("dotfiles/codex.toml");
    fs::write(&target, CODEX).unwrap();
    fs::set_permissions(&target, fs::Permissions::from_mode(0o640)).unwrap();
    symlink(&target, home.settings(Client::Codex)).unwrap();
    let launch = home.launch("youknow");

    home.register(Client::Codex, &launch, &[]).unwrap();
    assert!(home.settings(Client::Codex).is_symlink());
    assert!(
        fs::read_to_string(&target)
            .unwrap()
            .contains("mcp_servers.youknow")
    );
    assert_eq!(
        target.metadata().unwrap().permissions().mode() & 0o777,
        0o640
    );

    fs::remove_file(&target).unwrap();
    let problem = error(plan_registration(&home.client(Client::Codex), &launch, &[]));
    assert!(matches!(problem, Problem::Io(_)));
    assert!(home.settings(Client::Codex).is_symlink());
}

#[test]
fn finds_clients_by_program_or_settings() {
    let home = Home::new();
    let locations = home.locations();
    // A Codex that nobody has configured yet.
    let codex = find(Client::Codex, &locations).unwrap();
    assert_eq!(codex.settings, home.settings(Client::Codex));
    fs::remove_dir(home.path(".codex")).unwrap();
    for client in Client::ALL {
        assert!(find(client, &locations).is_none());
        fs::create_dir_all(home.settings(client).parent().unwrap()).unwrap();
        home.write(client, "");
        let found = find(client, &locations).unwrap();
        assert_eq!(
            (found.settings, found.version),
            (home.settings(client), None)
        );
    }

    let moved = Locations {
        codex_home: Some(home.path("moved codex")),
        claude_config_dir: Some(home.path("moved claude")),
        ..locations
    };
    for (client, file) in [
        (Client::Codex, "moved codex/config.toml"),
        (Client::ClaudeCode, "moved claude/.claude.json"),
        (Client::ClaudeCode, "moved claude/.config.json"),
    ] {
        assert!(find(client, &moved).is_none_or(|found| found.settings != home.path(file)));
        fs::create_dir_all(home.path(file).parent().unwrap()).unwrap();
        fs::write(home.path(file), "").unwrap();
        assert_eq!(find(client, &moved).unwrap().settings, home.path(file));
    }
}

#[cfg(unix)]
#[test]
fn asks_the_program_for_its_version() {
    use youknow_registration::Version;
    let home = Home::new();
    let locations = home.locations();
    let launch = home.launch("youknow");
    program(&home.path("programs/codex"), "echo codex-cli 0.99.0");
    program(
        &home.path("programs/claude"),
        "echo '2.1.358 (Claude Code)'",
    );

    let codex = find(Client::Codex, &locations).unwrap();
    let problem = error(plan_registration(&codex, &launch, &[]));
    assert!(matches!(
        problem,
        Problem::UnsupportedVersion {
            found: Version(0, 99, 0),
            ..
        }
    ));
    let claude = find(Client::ClaudeCode, &locations).unwrap();
    assert_eq!(claude.version, Some(Version(2, 1, 358)));

    // A client that fails is still there, only its version is unknown.
    program(&home.path("programs/codex"), "exit 1");
    assert_eq!(find(Client::Codex, &locations).unwrap().version, None);

    // One that says nothing and leaves a process behind, which keeps the pipe open.
    program(&home.path("programs/codex"), "/bin/sleep 20 &");
    let start = std::time::Instant::now();
    assert_eq!(find(Client::Codex, &locations).unwrap().version, None);
    assert!(start.elapsed() < Duration::from_secs(10));

    // A fresh Codex has no folder yet.
    fs::remove_dir(home.path(".codex")).unwrap();
    home.register(Client::Codex, &launch, &[]).unwrap();
}

/// npm installs a client on Windows as such a script.
#[cfg(windows)]
#[test]
fn asks_a_script_of_npm_for_its_version() {
    use youknow_registration::Version;
    let home = Home::new();
    let folder = home.path("Мои программы (1)");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("codex.cmd"), "@echo codex-cli 0.99.0\r\n").unwrap();
    let locations = Locations {
        programs: vec![folder],
        ..home.locations()
    };
    let codex = find(Client::Codex, &locations).unwrap();
    assert_eq!(codex.version, Some(Version(0, 99, 0)));
}

#[test]
fn accepts_only_an_installed_executable_and_a_plain_profile_id() {
    let home = Home::new();
    home.launch("youknow");
    let executable = home.path("youknow");
    for profile in ["", "a b", "--help", "é", &"a".repeat(129)] {
        assert!(matches!(
            Launch::new(&executable, profile, &[]),
            Err(Problem::InvalidLaunch(_))
        ));
    }
    // Claude Code would replace `${HOME}` with a folder.
    let value = "0123456789abcdef0123456789abcdef-buyer";
    let launch = Launch::new(&executable, value, &[]).unwrap();
    assert_eq!(launch.args(), ["--profile", value]);
    fs::create_dir(home.path("${HOME}")).unwrap();
    program(&home.path("${HOME}/youknow"), "");
    fs::write(home.path("plain"), "").unwrap();
    for path in [
        home.path("${HOME}/youknow"),
        home.path("missing"),
        home.path("programs"),
        PathBuf::from("youknow"),
    ] {
        assert!(
            matches!(
                Launch::new(&path, "main", &[]),
                Err(Problem::InvalidLaunch(_))
            ),
            "{path:?}"
        );
    }
    #[cfg(unix)]
    assert!(Launch::new(&home.path("plain"), "main", &[]).is_err());
}

#[test]
fn never_registers_a_private_program_of_the_app() {
    let home = Home::new();
    home.launch("App/youknow");
    home.launch("App/wallet-service");
    let (agent, service) = (home.path("App/youknow"), home.path("App/wallet-service"));
    let private: [&Path; 1] = [&service];
    assert!(Launch::new(&agent, "main", &private).is_ok());

    let detour = home.path("App/../App/wallet-service");
    for name in [&service, &detour] {
        let problem = error(Launch::new(name, "main", &private));
        assert!(matches!(problem, Problem::InvalidLaunch(_)), "{name:?}");
    }
    #[cfg(unix)]
    {
        let link = home.path("App/link");
        std::os::unix::fs::symlink(&service, &link).unwrap();
        assert!(Launch::new(&link, "main", &private).is_err());
    }
    // A wrong list must not pass as protection.
    let missing = home.path("App/missing");
    assert!(Launch::new(&agent, "main", &[&missing]).is_err());
}

#[test]
fn an_entry_with_runtime_options_is_not_ours() {
    let options = [
        r#"["--require", "/tmp/x.js", "--profile", "main"]"#,
        r#"["--profile", "main", "--service"]"#,
        r#"["--profile", "other"]"#,
    ];
    for client in Client::ALL {
        for args in options {
            let home = Home::new();
            let launch = home.launch("youknow");
            let receipt = home.register(client, &launch, &[]).unwrap();
            let text = home.read(client);
            let start = text.find("\"--profile\"").unwrap();
            let open = text[..start].rfind('[').unwrap();
            let close = open + text[open..].find(']').unwrap();
            let text = format!("{}{args}{}", &text[..open], &text[close + 1..]);
            home.write(client, &text);

            let problem = error(plan_registration(
                &home.client(client),
                &launch,
                std::slice::from_ref(&receipt),
            ));
            assert!(matches!(problem, Problem::NameTaken(_)), "{args}");
            assert_eq!(home.read(client), text);
        }
    }
}

#[test]
fn a_receipt_survives_a_restart() {
    let home = Home::new();
    let receipt = home
        .register(Client::Codex, &home.launch("youknow"), &[])
        .unwrap();
    let text = serde_json::to_string(&receipt).unwrap();
    assert_eq!(serde_json::from_str::<Receipt>(&text).unwrap(), receipt);
}
