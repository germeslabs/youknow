//! Which program answers for the Secret Service, and whether its keyring has a password.
//!
//! The D-Bus interface tells neither. Without these checks the credentials could land in a keyring that lies on the disk
//! as plain text. They find a wrong setup. They do not stop a hostile program of the same user.

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::{self, File};
use std::io::Read;
use std::os::unix::ffi::OsStringExt;
use std::path::{Path, PathBuf};

use nix::unistd::{Uid, User};
use youknow_wallet_import::store::StoreError;
use zbus::Connection;
use zbus::fdo::DBusProxy;
use zbus::names::{BusName, WellKnownName};

const SERVICE: &str = "org.freedesktop.secrets";
const GNOME_KEYRING: &str = "/usr/bin/gnome-keyring-daemon";
const COLLECTIONS: &str = "/org/freedesktop/secrets/collection/";
/// The first bytes of a keyring with a password. One without a password starts with `[keyring]`.
const ENCRYPTED_KEYRING: &[u8; 16] = b"GnomeKeyring\n\r\0\n";

/// GNOME Keyring of this user, the only service whose files we know how to check.
pub(crate) struct Backend {
    keyrings: PathBuf,
}

impl Backend {
    /// Starts the service when it is not running. A freshly started one is locked.
    pub(crate) async fn find(bus: &Connection) -> Result<Self, StoreError> {
        let process = match Self::process(bus).await {
            Ok(Some(process)) => process,
            _ => return Err(StoreError::Unavailable),
        };
        let process = Path::new("/proc").join(process.to_string());
        let is_known =
            fs::read_link(process.join("exe")).is_ok_and(|program| is_gnome_keyring(&program));
        if !is_known {
            return Err(StoreError::Unavailable);
        }
        let environment = fs::read(process.join("environ")).map_err(|_| StoreError::Unavailable)?;
        keyrings_folder(&environment)
            .map(|keyrings| Self { keyrings })
            .ok_or(StoreError::Unavailable)
    }

    async fn process(bus: &Connection) -> zbus::Result<Option<u32>> {
        let daemon = DBusProxy::new(bus).await?;
        let name = WellKnownName::try_from(SERVICE)?;
        if !daemon.name_has_owner(BusName::from(name.clone())).await? {
            daemon.start_service_by_name(name.clone(), 0).await?;
        }
        let owner = daemon
            .get_connection_credentials(BusName::from(name))
            .await?;
        let is_ours = owner.unix_user_id() == Some(Uid::effective().as_raw());
        Ok(owner.process_id().filter(|_| is_ours))
    }

    /// Whether the file of this collection is encrypted. Also refuses `session`, which has no file and is gone after a
    /// restart, and a file that cannot be read.
    pub(crate) fn has_password(&self, collection: &str) -> bool {
        let Some(name) = file_name(collection) else {
            return false;
        };
        let mut start = [0; ENCRYPTED_KEYRING.len()];
        File::open(self.keyrings.join(name))
            .and_then(|mut file| file.read_exact(&mut start))
            .is_ok_and(|()| &start == ENCRYPTED_KEYRING)
    }
}

/// After an update of the package the old program goes on until the next login, and Linux adds a note to its path. Only root
/// could make a file with that name.
fn is_gnome_keyring(program: &Path) -> bool {
    let path = program.to_str();
    path.is_some_and(|path| path.strip_suffix(" (deleted)").unwrap_or(path) == GNOME_KEYRING)
}

/// Found the same way as the service itself finds it.
fn keyrings_folder(environment: &[u8]) -> Option<PathBuf> {
    let variables: HashMap<&[u8], &[u8]> = environment
        .split(|byte| *byte == 0)
        .filter_map(|line| {
            let end = line.iter().position(|byte| *byte == b'=')?;
            Some((&line[..end], &line[end + 1..]))
        })
        .collect();
    let folder = |name: &[u8]| {
        let path = PathBuf::from(OsString::from_vec(variables.get(name)?.to_vec()));
        path.is_absolute().then_some(path)
    };
    let data = folder(b"XDG_DATA_HOME").or_else(|| {
        let home = folder(b"HOME").or_else(|| {
            let user = User::from_uid(Uid::effective()).ok()??;
            Some(user.dir)
        })?;
        Some(home.join(".local/share"))
    })?;
    Some(data.join("keyrings"))
}

/// In the path of a collection every byte except letters and digits is written as `_` and two hexadecimal digits.
fn file_name(collection: &str) -> Option<String> {
    let mut rest = collection.strip_prefix(COLLECTIONS)?.as_bytes();
    let mut name = Vec::new();
    while let Some((&byte, after)) = rest.split_first() {
        rest = after;
        name.push(match byte {
            b'_' => {
                let code = std::str::from_utf8(rest.get(..2)?).ok()?;
                rest = &rest[2..];
                u8::from_str_radix(code, 16).ok()?
            }
            _ => byte,
        });
    }
    let name = String::from_utf8(name).ok()?;
    let is_plain = !name.is_empty() && !name.contains(['/', '\0']);
    is_plain.then(|| format!("{name}.keyring"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_file_of_a_collection() {
        let name = |end: &str| file_name(&format!("{COLLECTIONS}{end}"));
        assert_eq!(name("login").as_deref(), Some("login.keyring"));
        assert_eq!(
            name("Default_5fkeyring").as_deref(),
            Some("Default_keyring.keyring")
        );
        for wrong in ["", "a_2fb", "a_00", "a_5", "a_zz", "a/b", "_2e_2e_2fx"] {
            assert_eq!(name(wrong), None, "{wrong}");
        }
        assert_eq!(file_name("/"), None);
    }

    #[test]
    fn knows_the_service_also_after_an_update() {
        let is_known = |path: &str| is_gnome_keyring(Path::new(path));
        assert!(is_known("/usr/bin/gnome-keyring-daemon"));
        assert!(is_known("/usr/bin/gnome-keyring-daemon (deleted)"));
        assert!(!is_known("/tmp/gnome-keyring-daemon"));
        assert!(!is_known("/tmp/usr/bin/gnome-keyring-daemon (deleted)"));
    }

    #[test]
    fn follows_the_environment_of_the_service() {
        let folder = |text: &str| keyrings_folder(text.as_bytes());
        assert_eq!(
            folder("A=b\0HOME=/home/a\0"),
            Some("/home/a/.local/share/keyrings".into())
        );
        assert_eq!(
            folder("HOME=/home/a\0XDG_DATA_HOME=/data"),
            Some("/data/keyrings".into())
        );
        assert_eq!(
            folder("XDG_DATA_HOME=data\0HOME=/home/a"),
            Some("/home/a/.local/share/keyrings".into())
        );
    }
}
