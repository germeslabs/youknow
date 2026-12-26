//! The list of registrations and the removal that the wallet service asks for.

use std::fs;
use std::path::PathBuf;

use tempfile::TempDir;
use youknow_registration::{
    Change, Client, Installation, Launch, Problem, Registrations, plan_registration,
};
use youknow_wallet_host::Registration;
use youknow_wallet_ipc::{ErrorCode, Name};

struct Home {
    folder: TempDir,
    registrations: Registrations,
}

const CODEX: &str = "model = \"gpt\"\n\n[mcp_servers.docs]\ncommand = \"docs\"\n";
const CLAUDE: &str = "{\n  \"mcpServers\": {\n    \"docs\": { \"command\": \"docs\" }\n  }\n}\n";

impl Home {
    fn new() -> Self {
        let folder = TempDir::new().unwrap();
        let registrations = Registrations::new(folder.path().join("registrations.json"));
        let home = Self {
            folder,
            registrations,
        };
        for client in Client::ALL {
            fs::write(home.client(client).settings, before(client)).unwrap();
        }
        home
    }

    /// The same files after a restart of the app.
    fn restarted(&self) -> Registrations {
        Registrations::new(self.path("registrations.json"))
    }

    fn path(&self, name: &str) -> PathBuf {
        self.folder.path().join(name)
    }

    fn client(&self, client: Client) -> Installation {
        Installation {
            client,
            settings: self.path(match client {
                Client::Codex => "config.toml",
                Client::ClaudeCode => ".claude.json",
            }),
            version: None,
        }
    }

    fn read(&self, client: Client) -> String {
        fs::read_to_string(self.client(client).settings).unwrap()
    }

    fn launch(&self, executable: &str, profile: &str) -> Launch {
        let executable = self.path(executable);
        fs::write(&executable, "").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&executable, fs::Permissions::from_mode(0o755)).unwrap();
        }
        Launch::new(&executable, profile, &[]).unwrap()
    }

    fn register(&self, client: Client, profile: &str, launch: &Launch) {
        let plan = self
            .registrations
            .plan(&self.client(client), launch)
            .unwrap();
        self.registrations.register(&name(profile), plan).unwrap();
    }

    fn register_everywhere(&self, profile: &str, launch: &Launch) {
        for client in Client::ALL {
            self.register(client, profile, launch);
        }
    }
}

fn before(client: Client) -> &'static str {
    match client {
        Client::Codex => CODEX,
        Client::ClaudeCode => CLAUDE,
    }
}

fn name(name: &str) -> Name {
    Name::try_from(name.to_owned()).unwrap()
}

#[tokio::test]
async fn the_service_removes_every_entry_of_a_profile_also_after_a_restart() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register_everywhere("buyer", &launch);
    // The app can already be uninstalled in part.
    fs::remove_file(home.path("youknow")).unwrap();

    let registrations: Box<dyn Registration> = Box::new(home.restarted());
    assert_eq!(registrations.remove(&name("other")).await, Ok(()));
    assert!(home.read(Client::Codex).contains("youknow"));

    // The second time there is nothing left, which is fine.
    for _ in 0..2 {
        assert_eq!(registrations.remove(&name("buyer")).await, Ok(()));
        for client in Client::ALL {
            assert_eq!(home.read(client), before(client));
        }
    }
}

#[tokio::test]
async fn removes_nothing_when_nothing_was_registered() {
    let home = Home::new();
    assert_eq!(home.registrations.remove(&name("buyer")).await, Ok(()));
    assert!(!home.path("registrations.json").exists());
}

#[tokio::test]
async fn one_client_that_fails_does_not_stop_the_other_and_can_be_repeated() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register_everywhere("buyer", &launch);
    let good = home.read(Client::Codex);
    fs::write(home.client(Client::Codex).settings, format!("{good}broken")).unwrap();

    let result = home.registrations.remove(&name("buyer")).await;
    assert_eq!(result, Err(ErrorCode::DeletePending));
    assert_eq!(home.read(Client::ClaudeCode), CLAUDE);
    assert_eq!(home.read(Client::Codex), format!("{good}broken"));

    fs::write(home.client(Client::Codex).settings, good).unwrap();
    assert_eq!(home.restarted().remove(&name("buyer")).await, Ok(()));
    assert_eq!(home.read(Client::Codex), CODEX);
}

#[tokio::test]
async fn an_entry_that_still_starts_the_wallet_is_not_reported_as_removed() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register(Client::Codex, "buyer", &launch);
    let changed = home.read(Client::Codex) + "env = { A = \"b\" }\n";
    fs::write(home.client(Client::Codex).settings, &changed).unwrap();
    assert!(matches!(
        home.registrations.remove_all(&name("buyer")),
        Err(Problem::Altered(_))
    ));
    assert_eq!(home.read(Client::Codex), changed);

    // The owner put something else there. It is not ours, and nothing of ours is left.
    let theirs = "[mcp_servers.youknow]\ncommand = \"theirs\"\n";
    fs::write(home.client(Client::Codex).settings, theirs).unwrap();
    assert_eq!(home.registrations.remove(&name("buyer")).await, Ok(()));
    assert_eq!(home.read(Client::Codex), theirs);
}

#[tokio::test]
async fn a_new_registration_takes_over_the_entry_of_the_old_one() {
    let home = Home::new();
    home.register_everywhere("buyer", &home.launch("old", "1-buyer"));
    let moved = home.launch("new", "1-buyer");
    let plan = home
        .registrations
        .plan(&home.client(Client::Codex), &moved)
        .unwrap();
    assert_eq!(plan.change(), Change::Update);
    home.register_everywhere("buyer", &moved);
    home.register_everywhere("second", &home.launch("new", "1-second"));

    // The entry belongs to the second profile now.
    assert_eq!(home.registrations.remove(&name("buyer")).await, Ok(()));
    for client in Client::ALL {
        assert!(home.read(client).contains("1-second"));
    }
    assert_eq!(home.registrations.remove(&name("second")).await, Ok(()));
    for client in Client::ALL {
        assert_eq!(home.read(client), before(client));
    }
}

#[tokio::test]
async fn a_crash_between_the_list_and_the_settings_leaves_no_forgotten_entry() {
    let home = Home::new();
    let old = home.launch("old", "1-buyer");
    home.register(Client::Codex, "buyer", &old);
    let with_old = home.read(Client::Codex);
    let new = home.launch("new", "1-buyer");

    // The list is written first. A write of the settings that fails stands for the crash.
    let plan = home
        .registrations
        .plan(&home.client(Client::Codex), &new)
        .unwrap();
    fs::write(home.client(Client::Codex).settings, "broken").unwrap();
    assert!(home.registrations.register(&name("buyer"), plan).is_err());

    // Before the settings were written, the old entry is still known.
    fs::write(home.client(Client::Codex).settings, &with_old).unwrap();
    let list = fs::read(home.path("registrations.json")).unwrap();
    assert_eq!(home.restarted().remove(&name("buyer")).await, Ok(()));
    assert_eq!(home.read(Client::Codex), CODEX);

    // After they were written, the new one is.
    fs::write(home.path("registrations.json"), list).unwrap();
    let plan = plan_registration(&home.client(Client::Codex), &new, &[]).unwrap();
    plan.apply().unwrap();
    assert_eq!(home.restarted().remove(&name("buyer")).await, Ok(()));
    assert_eq!(home.read(Client::Codex), CODEX);
}

#[tokio::test]
async fn a_damaged_list_is_not_an_empty_one() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register(Client::Codex, "buyer", &launch);
    for text in ["", "{", "{\"registrations\": [], \"more\": 1}"] {
        fs::write(home.path("registrations.json"), text).unwrap();
        let result = home.registrations.remove(&name("buyer")).await;
        assert_eq!(result, Err(ErrorCode::DeletePending));
        let plan = home
            .registrations
            .plan(&home.client(Client::Codex), &launch);
        assert!(matches!(plan, Err(Problem::DamagedRecords)));
        assert_eq!(
            fs::read_to_string(home.path("registrations.json")).unwrap(),
            text
        );
    }
}
