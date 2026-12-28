//! The list of registrations, what the window shows and the removal that the wallet service asks for.

use std::fs;
use std::path::PathBuf;

use tempfile::TempDir;
use youknow_registration::{
    Change, Client, ClientSettings, Installation, Launch, Locations, Problem, Registrations,
    plan_registration,
};
use youknow_wallet_host::{self as host, FoundClient, Offer, Registration, RegistrationProblem};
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
        fs::write(home.path("service"), "").unwrap();
        home
    }

    /// What the host calls, as after a restart of the app.
    fn host(&self) -> ClientSettings {
        ClientSettings {
            registrations: Registrations::new(self.path("registrations.json")),
            locations: Locations {
                home: self.path("home"),
                codex_home: Some(self.path("")),
                claude_config_dir: Some(self.path("")),
                programs: Vec::new(),
            },
            server: self.path("youknow"),
            private: vec![self.path("service")],
        }
    }

    async fn find(&self) -> Vec<FoundClient> {
        self.host().find(&name("buyer"), "1-buyer").await.unwrap()
    }

    /// The offers for Codex and Claude Code.
    async fn offers(&self) -> [Offer; 2] {
        let offers = self.find().await.into_iter().map(|one| offer(one.offer));
        offers.collect::<Vec<_>>().try_into().ok().unwrap()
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

fn offer(offer: Result<Offer, RegistrationProblem>) -> Offer {
    offer.unwrap_or_else(|problem| panic!("{problem:?}"))
}

fn problem(one: FoundClient) -> RegistrationProblem {
    one.offer.err().expect("it cannot be connected")
}

fn place(server: &str, project: Option<&str>) -> host::Place {
    host::Place {
        server: server.to_owned(),
        project: project.map(str::to_owned),
    }
}

#[tokio::test]
async fn the_window_shows_each_change_and_writes_only_the_chosen_one() {
    let home = Home::new();
    home.launch("youknow", "1-buyer");

    let [codex, claude] = home.offers().await;
    for (client, offer) in Client::ALL.into_iter().zip([&codex, &claude]) {
        assert_eq!(offer.change, host::Change::Add);
        let settings = home.client(client).settings;
        assert_eq!(offer.settings, settings.display().to_string());
        assert!(offer.entry.contains("1-buyer") && !offer.entry.contains("docs"));
        assert!(offer.direct_wallets.is_empty());
        assert_eq!(home.read(client), before(client));
    }
    assert!(!home.path("registrations.json").exists());

    let entry = codex.entry.clone();
    assert_eq!((codex.write)(), Ok(()));
    assert!(home.read(Client::Codex).contains(entry.trim()));
    assert_eq!(home.read(Client::ClaudeCode), CLAUDE);

    let [codex, claude] = home.offers().await;
    assert_eq!(codex.change, host::Change::Nothing);
    assert_eq!(claude.change, host::Change::Add);
    assert_eq!((claude.write)(), Ok(()));

    assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
    for client in Client::ALL {
        assert_eq!(home.read(client), before(client));
    }
}

#[tokio::test]
async fn the_window_disconnects_one_client_and_leaves_the_rest() {
    for (index, client) in Client::ALL.into_iter().enumerate() {
        let home = Home::new();
        let launch = home.launch("youknow", "1-buyer");
        let other = Client::ALL[1 - index];
        assert!(home.find().await.iter().all(|one| one.removal.is_none()));
        home.register_everywhere("buyer", &launch);
        // The program is gone, so the client can only be disconnected.
        fs::remove_file(home.path("youknow")).unwrap();
        let connected = home.read(other);

        let one = home.find().await.remove(index);
        assert!(one.offer.is_err());
        let removal = one.removal.unwrap();
        let settings = home.client(client).settings;
        assert_eq!(removal.settings, settings.display().to_string());
        assert!(removal.entry.contains("1-buyer") && !removal.entry.contains("docs"));
        assert_ne!(home.read(client), before(client), "a look removes nothing");

        assert_eq!((removal.write)(), Ok(()));
        assert_eq!(home.read(client), before(client));
        assert_eq!(home.read(other), connected);
        let found = home.find().await;
        assert!(found[index].removal.is_none() && found[1 - index].removal.is_some());

        // The list forgot only this client, so the wallet can still be deleted.
        let list = fs::read_to_string(home.path("registrations.json")).unwrap();
        assert_eq!(list.matches("\"receipt\"").count(), 1, "{list}");
        assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
        assert_eq!(home.read(other), before(other));
    }
}

#[tokio::test]
async fn the_window_removes_only_the_entry_that_it_showed() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register(Client::Codex, "buyer", &launch);
    let removal = home.find().await.remove(0).removal.unwrap();
    let ours = home.read(Client::Codex);
    let changed = format!("{ours}env = {{ A = \"b\" }}\n");
    fs::write(home.client(Client::Codex).settings, &changed).unwrap();
    assert!((removal.write)().is_err());
    assert_eq!(home.read(Client::Codex), changed);

    // The owner hears that the entry is ours and why it stays.
    let found = home.find().await.remove(0);
    assert!(found.removal.is_none());
    assert!(problem(found).reason.contains("by hand"));

    // Another edit in between stays, and a failed removal is not forgotten.
    fs::write(home.client(Client::Codex).settings, &ours).unwrap();
    let removal = home.find().await.remove(0).removal.unwrap();
    fs::write(
        home.client(Client::Codex).settings,
        format!("a = 1\n{ours}"),
    )
    .unwrap();
    assert_eq!((removal.write)(), Ok(()));
    assert_eq!(home.read(Client::Codex), format!("a = 1\n{CODEX}"));
}

#[tokio::test]
async fn the_window_does_not_remove_what_somebody_else_registered() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register(Client::Codex, "buyer", &launch);
    let theirs = "[mcp_servers.youknow]\ncommand = \"theirs\"\n";
    fs::write(home.client(Client::Codex).settings, theirs).unwrap();
    assert!(home.find().await.remove(0).removal.is_none());
}

#[tokio::test]
async fn the_window_shows_what_is_in_the_way_of_one_client() {
    let home = Home::new();
    home.launch("youknow", "1-buyer");
    fs::write(
        home.client(Client::Codex).settings,
        "[mcp_servers.youknow]\ncommand = \"theirs\"\nenv = { KEY = \"secret\" }\n",
    )
    .unwrap();
    fs::write(
        home.client(Client::ClaudeCode).settings,
        r#"{"projects": {"/work": {"mcpServers": {"pay": {"command": "npx", "args": ["-y", "@coinbase/cdp-cli", "mcp"]}}}}}"#,
    )
    .unwrap();

    let mut found = home.find().await.into_iter();
    let taken = problem(found.next().unwrap());
    assert_eq!(taken.places, [place("youknow", None)]);
    assert!(!format!("{taken:?}").contains("secret"));
    let claude = offer(found.next().unwrap().offer);
    assert_eq!(claude.direct_wallets, [place("pay", Some("/work"))]);
}

#[tokio::test]
async fn the_window_does_not_write_a_change_that_became_another_one() {
    let home = Home::new();
    home.launch("youknow", "1-buyer");
    let [codex, _] = home.offers().await;
    let theirs = "[mcp_servers.youknow]\ncommand = \"theirs\"\n";
    fs::write(home.client(Client::Codex).settings, theirs).unwrap();
    assert!((codex.write)().is_err());
    assert_eq!(home.read(Client::Codex), theirs);
}

#[tokio::test]
async fn without_a_usable_server_the_window_offers_nothing() {
    let home = Home::new();
    // Not installed, and then one of the programs that agents may not start.
    for file in ["", "service"] {
        let mut host = home.host();
        if !file.is_empty() {
            home.launch(file, "1-buyer");
            host.server = home.path(file);
        }
        let found = host.find(&name("buyer"), "1-buyer").await.unwrap();
        assert_eq!(found.len(), 2);
        for one in found {
            assert!(problem(one).places.is_empty());
        }
    }
}

#[tokio::test]
async fn a_client_that_is_not_there_is_not_shown() {
    let home = Home::new();
    home.launch("youknow", "1-buyer");
    let mut host = home.host();
    host.locations.codex_home = Some(home.path("no codex"));
    let found = host.find(&name("buyer"), "1-buyer").await.unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].client, host::Client::ClaudeCode);
}

#[tokio::test]
async fn the_service_removes_every_entry_of_a_profile_also_after_a_restart() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register_everywhere("buyer", &launch);
    // The app can already be uninstalled in part.
    fs::remove_file(home.path("youknow")).unwrap();

    let registrations: Box<dyn Registration> = Box::new(home.host());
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
    assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
    assert!(!home.path("registrations.json").exists());
}

#[tokio::test]
async fn one_client_that_fails_does_not_stop_the_other_and_can_be_repeated() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register_everywhere("buyer", &launch);
    let good = home.read(Client::Codex);
    fs::write(home.client(Client::Codex).settings, format!("{good}broken")).unwrap();

    let result = home.host().remove(&name("buyer")).await;
    assert_eq!(result, Err(ErrorCode::DeletePending));
    assert_eq!(home.read(Client::ClaudeCode), CLAUDE);
    assert_eq!(home.read(Client::Codex), format!("{good}broken"));

    fs::write(home.client(Client::Codex).settings, good).unwrap();
    assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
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
    assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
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
    assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
    for client in Client::ALL {
        assert!(home.read(client).contains("1-second"));
    }
    assert_eq!(home.host().remove(&name("second")).await, Ok(()));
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
    assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
    assert_eq!(home.read(Client::Codex), CODEX);

    // After they were written, the new one is.
    fs::write(home.path("registrations.json"), list).unwrap();
    let plan = plan_registration(&home.client(Client::Codex), &new, &[]).unwrap();
    plan.apply().unwrap();
    assert_eq!(home.host().remove(&name("buyer")).await, Ok(()));
    assert_eq!(home.read(Client::Codex), CODEX);
}

#[tokio::test]
async fn a_damaged_list_is_not_an_empty_one() {
    let home = Home::new();
    let launch = home.launch("youknow", "1-buyer");
    home.register(Client::Codex, "buyer", &launch);
    for text in ["", "{", "{\"registrations\": [], \"more\": 1}"] {
        fs::write(home.path("registrations.json"), text).unwrap();
        let result = home.host().remove(&name("buyer")).await;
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
