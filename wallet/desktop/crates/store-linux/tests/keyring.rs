//! The store against a real GNOME Keyring with made-up credentials. Needs `dbus-daemon`, `gnome-keyring-daemon` and
//! `secret-tool`, on Ubuntu the packages `dbus`, `gnome-keyring` and `libsecret-tools`.
#![cfg(target_os = "linux")]

mod support;

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use secret_service::{EncryptionType, SecretService};
use support::{Bus, Running, wait_until};
use tempfile::TempDir;
use youknow_wallet_import::store::{ProfileScope, SecretItems, StoreError};
use youknow_wallet_import::testing::{Marker, address, check_adapter, check_blocked_adapter};
use youknow_wallet_import::vault::{Vault, VaultError};
use youknow_wallet_store_linux::SecretServiceStore;
use zbus::fdo::DBusProxy;
use zbus::names::BusName;
use zbus::{
    Connection, ObjectPath, OwnedObjectPath, OwnedVariant, Proxy, Variant, connection::Builder,
};

const LOGIN: &str = "/org/freedesktop/secrets/collection/login";

/// One user with a home folder. The keyring can be stopped and started again, as at a new login.
struct Desktop {
    bus: Bus,
    home: TempDir,
    keyring: Option<Running>,
}

impl Desktop {
    fn new() -> Self {
        Self {
            bus: Bus::start(),
            home: TempDir::new().unwrap(),
            keyring: None,
        }
    }

    fn unlocked() -> Self {
        let mut desktop = Self::new();
        desktop.log_in(Some("the password of the login"));
        desktop
    }

    /// Without a password the keyring stays locked, as after an automatic login.
    fn log_in(&mut self, password: Option<&str>) {
        self.log_in_with("gnome-keyring-daemon", password);
    }

    fn log_in_with(&mut self, program: &str, password: Option<&str>) {
        self.keyring = None;
        wait_until("the old keyring is gone", || !self.has_keyring());
        let mut command = self.command(program);
        command.args(["--foreground", "--components=secrets"]);
        if password.is_some() {
            command.arg("--unlock");
        }
        let mut keyring = command
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("these tests need gnome-keyring-daemon");
        let mut input = keyring.stdin.take().unwrap();
        input
            .write_all(password.unwrap_or_default().as_bytes())
            .unwrap();
        drop(input);
        self.keyring = Some(Running(keyring));
        wait_until("the keyring answers", || self.has_keyring());
    }

    fn command(&self, program: &str) -> Command {
        let mut command = Command::new(program);
        command
            .env("DBUS_SESSION_BUS_ADDRESS", &self.bus.address)
            .env("HOME", self.home.path())
            .env("XDG_RUNTIME_DIR", self.home.path())
            .env_remove("XDG_DATA_HOME");
        command
    }

    /// Connects as another program of the same user.
    fn on_bus<T>(&self, work: impl AsyncFnOnce(Connection) -> zbus::Result<T>) -> T {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let bus = Builder::address(self.bus.address.as_str());
        runtime
            .block_on(async { work(bus.build().await?).await })
            .unwrap()
    }

    fn has_keyring(&self) -> bool {
        self.on_bus(async |bus| {
            let daemon = DBusProxy::new(&bus).await?;
            let name = BusName::try_from("org.freedesktop.secrets")?;
            Ok(daemon.name_has_owner(name).await?)
        })
    }

    fn lock(&self) {
        self.on_bus(async |bus| {
            let path = "/org/freedesktop/secrets";
            let interface = "org.freedesktop.Secret.Service";
            let service = Proxy::new(&bus, "org.freedesktop.secrets", path, interface).await?;
            let login = ObjectPath::try_from(LOGIN)?;
            service.call_method("Lock", &(vec![login],)).await?;
            Ok(())
        });
    }

    /// Creates a second keyring or unlocks it without a prompt. GNOME Keyring has this only for tools and tests.
    fn master_password(&self, method: &str, keyring: Option<&str>) -> String {
        self.on_bus(async |bus| {
            let name = "org.freedesktop.secrets";
            let path = "/org/freedesktop/secrets";
            let service = Proxy::new(&bus, name, path, "org.freedesktop.Secret.Service").await?;
            let (_, session): (OwnedVariant, OwnedObjectPath) = service
                .call("OpenSession", &("plain", Variant::from("")))
                .await?;
            let none: &[u8] = &[];
            let password: &[u8] = b"the password of the other keyring";
            let password = (session, none, password, "text/plain");
            let interface = "org.gnome.keyring.InternalUnsupportedGuiltRiddenInterface";
            let internal = Proxy::new(&bus, name, path, interface).await?;
            if let Some(keyring) = keyring {
                let keyring = ObjectPath::try_from(keyring)?;
                internal.call_method(method, &(keyring, password)).await?;
                return Ok(String::new());
            }
            let label = (
                "org.freedesktop.Secret.Collection.Label",
                Variant::from("other"),
            );
            let properties = HashMap::from([label]);
            let made: OwnedObjectPath = internal.call(method, &(properties, password)).await?;
            Ok(made.to_string())
        })
    }

    fn make_default(&self, keyring: &str) {
        self.on_bus(async |bus| {
            let path = "/org/freedesktop/secrets";
            let interface = "org.freedesktop.Secret.Service";
            let service = Proxy::new(&bus, "org.freedesktop.secrets", path, interface).await?;
            let keyring = ObjectPath::try_from(keyring)?;
            service
                .call_method("SetAlias", &("default", keyring))
                .await?;
            Ok(())
        });
    }

    fn signal(&self, name: &str) {
        let keyring = self.keyring.as_ref().unwrap().0.id().to_string();
        let sent = Command::new("kill").args([name, &keyring]).status();
        assert!(sent.unwrap().success());
    }

    fn keyring_file(&self) -> PathBuf {
        self.home.path().join(".local/share/keyrings/login.keyring")
    }

    fn store(&self) -> SecretServiceStore {
        SecretServiceStore::on_bus(self.bus.address.clone())
    }

    fn vault(&self) -> Vault<SecretServiceStore> {
        Vault::new(self.store(), ProfileScope::new("test", "one").unwrap())
    }

    fn import(&self, marker: &Marker) -> u64 {
        let mut vault = self.vault();
        let generation = vault.stage(&marker.secrets()).unwrap();
        vault.commit(generation, address('a')).unwrap();
        generation
    }
}

#[test]
fn keeps_and_removes_whole_sets() {
    let desktop = Desktop::unlocked();
    check_adapter(|| desktop.store());
}

#[test]
fn credentials_survive_a_new_login_and_lie_encrypted_on_the_disk() {
    let mut desktop = Desktop::unlocked();
    let marker = Marker::new(7);
    let generation = desktop.import(&marker);
    desktop.log_in(Some("the password of the login"));
    let read = |desktop: &Desktop| {
        desktop
            .vault()
            .with_buyer_secrets(generation, |secrets| marker.is_same(secrets))
    };
    assert_eq!(read(&desktop), Ok(true));
    for value in [&marker.key_id, &marker.key_secret, &marker.wallet_secret] {
        assert!(!contains(desktop.home.path(), value.as_bytes()));
    }
    desktop.vault().erase().unwrap();
    assert_eq!(read(&desktop), Err(VaultError::NotConfigured));
}

/// Whether a file below the folder has these bytes.
fn contains(folder: &Path, wanted: &[u8]) -> bool {
    fs::read_dir(folder).unwrap().any(|entry| {
        let entry = entry.unwrap();
        let kind = entry.file_type().unwrap();
        if kind.is_dir() {
            contains(&entry.path(), wanted)
        } else {
            kind.is_file() && has(&fs::read(entry.path()).unwrap(), wanted)
        }
    })
}

fn has(bytes: &[u8], wanted: &[u8]) -> bool {
    bytes.windows(wanted.len()).any(|part| part == wanted)
}

#[test]
fn a_locked_keyring_is_never_an_empty_one() {
    let mut desktop = Desktop::unlocked();
    let marker = Marker::new(7);
    let generation = desktop.import(&marker);
    let sign = |desktop: &Desktop| desktop.vault().with_buyer_secrets(generation, |_| ());
    assert_eq!(sign(&desktop), Ok(()));

    // Between two reads, as between the consent and the signature.
    desktop.lock();
    assert_eq!(sign(&desktop), Err(VaultError::WalletLocked));
    check_blocked_adapter(&desktop.store(), StoreError::Locked);

    // After an automatic login the keyring has not been open at all.
    desktop.log_in(None);
    assert_eq!(sign(&desktop), Err(VaultError::WalletLocked));
    check_blocked_adapter(&desktop.store(), StoreError::Locked);

    desktop.log_in(Some("the password of the login"));
    assert_eq!(sign(&desktop), Ok(()));
}

#[test]
fn a_missing_service_is_unavailable() {
    let nowhere = SecretServiceStore::on_bus("unix:path=/nonexistent/bus".into());
    check_blocked_adapter(&nowhere, StoreError::Unavailable);

    let mut desktop = Desktop::new();
    check_blocked_adapter(&desktop.store(), StoreError::Unavailable);
    desktop.log_in(None);
    assert!(!desktop.keyring_file().exists());
    check_blocked_adapter(&desktop.store(), StoreError::Unavailable);

    desktop.log_in(Some("the password of the login"));
    assert_eq!(desktop.store().probe(), Ok(()));
    desktop.keyring = None;
    wait_until("the keyring is gone", || !desktop.has_keyring());
    check_blocked_adapter(&desktop.store(), StoreError::Unavailable);
}

#[test]
fn a_service_that_hangs_is_unavailable() {
    let desktop = Desktop::unlocked();
    desktop.signal("-STOP");
    assert_eq!(desktop.store().probe(), Err(StoreError::Unavailable));
    desktop.signal("-CONT");
    assert_eq!(desktop.store().probe(), Ok(()));
}

/// GNOME Keyring saves a keyring with an empty password as plain text, and says nothing about it on the bus.
#[test]
fn a_keyring_without_a_password_is_refused() {
    let mut desktop = Desktop::new();
    fs::create_dir_all(desktop.keyring_file().parent().unwrap()).unwrap();
    fs::write(
        desktop.keyring_file(),
        "[keyring]\ndisplay-name=Login\nctime=0\nmtime=0\nlock-on-idle=false\nlock-after=false\n",
    )
    .unwrap();
    desktop.log_in(None);

    // The service itself takes a secret without a question.
    let mut tool = desktop
        .command("secret-tool")
        .args(["store", "--label=test", "name", "plain"])
        .stdin(Stdio::piped())
        .spawn()
        .expect("these tests need secret-tool");
    tool.stdin.take().unwrap().write_all(b"marker").unwrap();
    assert!(tool.wait().unwrap().success());
    assert!(contains(desktop.home.path(), b"marker"));

    check_blocked_adapter(&desktop.store(), StoreError::Unavailable);
}

/// The copy does the same work and has the same protected file. Only its place on the disk is different.
#[test]
fn another_program_with_the_name_of_the_service_is_refused() {
    let mut desktop = Desktop::unlocked();
    assert_eq!(desktop.store().probe(), Ok(()));
    let copy = desktop.home.path().join("gnome-keyring-daemon");
    fs::copy("/usr/bin/gnome-keyring-daemon", &copy).unwrap();
    desktop.log_in_with(copy.to_str().unwrap(), Some("the password of the login"));
    check_blocked_adapter(&desktop.store(), StoreError::Unavailable);
}

/// The owner can choose another default keyring in "Passwords and Keys".
#[test]
fn credentials_in_another_keyring_are_neither_missing_nor_deleted() {
    let mut desktop = Desktop::unlocked();
    let marker = Marker::new(7);
    let generation = desktop.import(&marker);
    let is_refused = |desktop: &Desktop| {
        let mut vault = desktop.vault();
        assert_eq!(desktop.store().probe(), Ok(()));
        assert_eq!(vault.reopen(), Err(VaultError::StorageUnavailable));
        assert_eq!(vault.erase(), Err(VaultError::StorageUnavailable));
        let staged = vault.stage(&marker.secrets());
        assert_eq!(staged, Err(VaultError::StorageUnavailable));
    };
    let other = desktop.master_password("CreateWithMasterPassword", None);
    desktop.make_default(&other);
    is_refused(&desktop);
    desktop.lock();
    is_refused(&desktop);

    // The service has not opened the old keyring since its start.
    desktop.log_in(None);
    desktop.master_password("UnlockWithMasterPassword", Some(&other));
    is_refused(&desktop);

    desktop.log_in(Some("the password of the login"));
    desktop.make_default(LOGIN);
    let read = desktop
        .vault()
        .with_buyer_secrets(generation, |secrets| marker.is_same(secrets));
    assert_eq!(read, Ok(true));
}

/// Other programs of the user can watch the bus.
#[test]
fn no_value_is_readable_on_the_bus() {
    let desktop = Desktop::unlocked();
    let log = desktop.home.path().join("bus.log");
    let watch = Command::new("dbus-monitor")
        .args(["--address", &desktop.bus.address, "--binary"])
        .stdout(fs::File::create(&log).unwrap())
        .spawn();
    let _watch = Running(watch.expect("these tests need dbus-monitor"));
    let saw = |wanted: &str| has(&fs::read(&log).unwrap(), wanted.as_bytes());
    let say = |text: &str| {
        // The name of an unknown destination passes the bus like any other text.
        desktop.on_bus(async |bus| {
            let to = Some("org.freedesktop.DBus");
            let path = "/org/freedesktop/DBus";
            let _ = bus
                .call_method(to, path, to, "NameHasOwner", &format!("a.{text}"))
                .await;
            Ok(())
        });
    };
    wait_until("the bus is watched", || {
        say("begin");
        saw("a.begin")
    });
    let marker = Marker::new(7);
    let generation = desktop.import(&marker);
    let read = desktop
        .vault()
        .with_buyer_secrets(generation, |secrets| marker.is_same(secrets));
    assert_eq!(read, Ok(true));
    say("end");
    wait_until("everything is written down", || saw("a.end"));
    assert!(saw("wallet-secret"), "the names are not encrypted");
    for value in [&marker.key_id, &marker.key_secret, &marker.wallet_secret] {
        assert!(!saw(value));
    }
}

/// Whoever writes to the keyring must not be able to choose which of two values we read.
#[test]
fn two_items_with_one_name_are_refused_until_both_are_deleted() {
    let desktop = Desktop::unlocked();
    let marker = Marker::new(7);
    let generation = desktop.import(&marker);
    let name = format!("markets.youknow.wallet/buyer/84532/test/one/{generation}/wallet-secret");
    desktop.on_bus(async |bus| {
        let service = SecretService::connect_with_existing(EncryptionType::Plain, bus);
        let service = service.await.unwrap();
        let keyring = service.get_default_collection().await.unwrap();
        let attributes = [("xdg:schema", "markets.youknow.wallet"), ("name", &name)];
        let item = keyring.create_item("copy", attributes.into(), b"other", false, "text/plain");
        item.await.unwrap();
        Ok(())
    });
    let mut vault = desktop.vault();
    assert_eq!(
        vault.with_buyer_secrets(generation, |_| ()),
        Err(VaultError::StorageUnavailable)
    );
    vault.erase().unwrap();
    assert!(!contains_item(&desktop, &name));
}

fn contains_item(desktop: &Desktop, name: &str) -> bool {
    let found = desktop
        .command("secret-tool")
        .args(["lookup", "name", name])
        .output();
    !found.unwrap().stdout.is_empty()
}

/// Not a wish but the reason why this store alone does not allow a signature: see `docs/specs/wallet/w08-linux.md`. If
/// this test fails one day, the keyring has begun to tell programs apart.
#[test]
fn any_program_of_the_user_can_read_an_unlocked_keyring() {
    let desktop = Desktop::unlocked();
    let marker = Marker::new(7);
    let generation = desktop.import(&marker);
    let name = format!("markets.youknow.wallet/buyer/84532/test/one/{generation}/wallet-secret");
    let found = desktop
        .command("secret-tool")
        .args(["lookup", "name", &name])
        .output()
        .expect("these tests need secret-tool");
    assert!(has(&found.stdout, marker.wallet_secret.as_bytes()));
}
