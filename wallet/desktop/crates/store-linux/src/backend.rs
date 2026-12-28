//! Which program answers for the Secret Service, and whether its keyring has a password.
//!
//! The D-Bus interface tells neither. Without these checks the credentials could land in a keyring that lies on the disk
//! as plain text. They find a wrong setup. They do not stop a hostile program of the same user.

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::{self, File, Metadata};
use std::io::Read;
use std::os::unix::ffi::OsStringExt;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use nix::unistd::{Uid, User};
use youknow_wallet_import::store::StoreError;
use zbus::Connection;
use zbus::fdo::{ConnectionCredentials, DBusProxy};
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
        if !runs_installed_program(&process, GNOME_KEYRING) {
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
        Ok(process_of(&owner, Uid::effective()))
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

/// `None` for a process of another user.
fn process_of(owner: &ConnectionCredentials, user: Uid) -> Option<u32> {
    let is_theirs = owner.unix_user_id() == Some(user.as_raw());
    owner.process_id().filter(|_| is_theirs)
}

/// Whether this process runs the installed program. After an update of the package the old one goes on until the next login:
/// Linux adds a note to its path, and no name leads to the file any more.
///
/// The path alone is no proof, because a user can show any file under any path to an own process. So the file has to be the
/// installed one, or a deleted one that belongs to root.
fn runs_installed_program(process: &Path, program: &str) -> bool {
    let link = process.join("exe");
    let Ok(path) = fs::read_link(&link) else {
        return false;
    };
    // Follows the link to the file that runs, also when it is deleted.
    let Ok(running) = fs::metadata(&link) else {
        return false;
    };
    if path == Path::new(program) {
        fs::metadata(program).is_ok_and(|installed| is_same_file(&running, &installed))
    } else {
        path == Path::new(&format!("{program} (deleted)")) && is_old_version(&running)
    }
}

fn is_same_file(one: &Metadata, other: &Metadata) -> bool {
    (one.dev(), one.ino()) == (other.dev(), other.ino())
}

fn is_old_version(running: &Metadata) -> bool {
    running.uid() == 0 && running.nlink() == 0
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
    use std::process::Command;

    use super::*;
    use crate::support::copy_program;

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
    fn refuses_a_service_of_another_user() {
        let user = Uid::from_raw(1000);
        let owner = |uid| {
            ConnectionCredentials::default()
                .set_unix_user_id(uid)
                .set_process_id(7)
        };
        assert_eq!(process_of(&owner(1000), user), Some(7));
        assert_eq!(process_of(&owner(1001), user), None);
        assert_eq!(process_of(&owner(0), user), None);
        let nameless = ConnectionCredentials::default().set_process_id(7);
        assert_eq!(process_of(&nameless, user), None);
    }

    /// Files of root need root, so only root sees that the old version of a package is accepted.
    #[test]
    fn a_deleted_program_has_to_belong_to_root() {
        let folder = tempfile::TempDir::new().unwrap();
        let program = folder.path().join("sleep");
        copy_program("/usr/bin/sleep", &program);
        let mut running = Command::new(&program).arg("60").spawn().unwrap();
        let process = Path::new("/proc").join(running.id().to_string());
        let is_known = |program: &Path| runs_installed_program(&process, program.to_str().unwrap());

        let before = is_known(&program);
        // The way of a package manager: a new file takes the name of the old one.
        let new = folder.path().join("new");
        copy_program("/usr/bin/sleep", &new);
        fs::rename(&new, &program).unwrap();
        let after = is_known(&program);
        let other = is_known(Path::new("/usr/bin/sleep"));
        running.kill().unwrap();
        running.wait().unwrap();
        assert!(before);
        assert_eq!(after, Uid::effective().is_root());
        assert!(!other);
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
