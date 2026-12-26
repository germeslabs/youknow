use std::collections::HashMap;
use std::thread;
use std::time::Duration;

use nix::unistd::Uid;
use secret_service::{Collection, EncryptionType, Error, Item, SecretService};
use tokio::runtime;
use youknow_wallet_import::Secret;
use youknow_wallet_import::store::{ItemName, SecretItems, StoreError};

use crate::backend::Backend;

const LIMIT: Duration = Duration::from_secs(10);
/// Shown to the owner in the keyring app of the desktop. The attributes are not secret and not encrypted.
const LABEL: &str = "YouKnow wallet";
const SCHEMA: &str = "markets.youknow.wallet";

/// The default keyring of the signed-in user.
///
/// Every call opens its own connection, so nothing of an earlier one is reused: not a key, not an answer, not a keyring
/// that was unlocked then. No call asks the owner to unlock the keyring: it answers [`StoreError::Locked`].
pub struct SecretServiceStore {
    bus: String,
}

impl SecretServiceStore {
    /// Takes the bus that systemd made for this user, not the one from `DBUS_SESSION_BUS_ADDRESS`: whoever starts the app
    /// sets its variables.
    pub fn of_this_user() -> Self {
        Self::on_bus(format!("unix:path=/run/user/{}/bus", Uid::effective()))
    }

    /// Only for tests with a bus of their own.
    #[doc(hidden)]
    pub fn on_bus(bus: String) -> Self {
        Self { bus }
    }

    /// Runs `work` with the unlocked, protected keyring. The thread has its own runtime because the caller may already be
    /// inside one. When the time is up, the connection closes and the service drops what it was asked for.
    fn with_keyring<T: Send>(
        &self,
        work: impl AsyncFnOnce(&SecretService<'_>, &Collection<'_>) -> Result<T, Error> + Send,
    ) -> Result<T, StoreError> {
        let run = || {
            let runtime = runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|_| StoreError::Unavailable)?;
            runtime
                .block_on(async { tokio::time::timeout(LIMIT, self.open(work)).await })
                .unwrap_or(Err(StoreError::Unavailable))
        };
        thread::scope(|scope| {
            thread::Builder::new()
                .spawn_scoped(scope, run)
                .map_err(|_| StoreError::Unavailable)?
                .join()
                .unwrap_or(Err(StoreError::Unavailable))
        })
    }

    async fn open<T>(
        &self,
        work: impl AsyncFnOnce(&SecretService<'_>, &Collection<'_>) -> Result<T, Error>,
    ) -> Result<T, StoreError> {
        let bus = zbus::connection::Builder::address(self.bus.as_str())
            .build()
            .await
            .map_err(|_| StoreError::Unavailable)?;
        let backend = Backend::find(&bus).await?;
        // The values are encrypted on the bus too: other programs of the user can watch it.
        let service = SecretService::connect_with_existing(EncryptionType::Dh, bus)
            .await
            .map_err(meaning)?;
        let keyring = service.get_default_collection().await.map_err(meaning)?;
        if !backend.has_password(&keyring.collection_path) {
            return Err(StoreError::Unavailable);
        }
        keyring.ensure_unlocked().await.map_err(meaning)?;
        work(&service, &keyring).await.map_err(meaning)
    }
}

impl SecretItems for SecretServiceStore {
    fn probe(&self) -> Result<(), StoreError> {
        self.with_keyring(async |_, _| Ok(()))
    }

    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError> {
        self.with_keyring(async |service, keyring| {
            only_one(find(service, keyring, name.as_str()).await?)?;
            let label = format!("{LABEL}: {}", name.as_str());
            let kind = "application/octet-stream";
            keyring
                .create_item(&label, attributes(name), value.expose(), true, kind)
                .await?;
            Ok(())
        })
    }

    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError> {
        self.with_keyring(async |service, keyring| {
            match only_one(find(service, keyring, name.as_str()).await?)? {
                Some(item) => Ok(Some(Secret::new(item.get_secret().await?))),
                None => Ok(None),
            }
        })
    }

    fn delete(&self, name: &ItemName) -> Result<(), StoreError> {
        self.with_keyring(async |service, keyring| {
            for item in find(service, keyring, name.as_str()).await? {
                item.delete().await?;
            }
            Ok(())
        })
    }
}

fn attributes(name: &ItemName) -> HashMap<&str, &str> {
    HashMap::from([("xdg:schema", SCHEMA), ("name", name.as_str())])
}

/// Looks into every keyring, also a locked one. The owner may have made another keyring the default since the import. Then
/// the store must not look empty, and a deletion must not report success while the credentials are still there.
async fn find<'a>(
    service: &'a SecretService<'_>,
    keyring: &Collection<'_>,
    name: &str,
) -> Result<Vec<Item<'a>>, Error> {
    // Without the schema: GNOME Keyring does not match it in a keyring that has not been open since the login.
    let by_name = HashMap::from([("name", name)]);
    let found = service.search_items(by_name).await?;
    let is_locked = !found.locked.is_empty();
    let items: Vec<_> = found.unlocked.into_iter().chain(found.locked).collect();
    let is_here = |item: &Item<'_>| {
        let parent = item.item_path.as_str().rsplit_once('/');
        parent.is_some_and(|(parent, _)| parent == keyring.collection_path.as_str())
    };
    if !items.iter().all(is_here) {
        return Err(Error::NoResult);
    }
    if is_locked {
        // Since `open`.
        return Err(Error::Locked);
    }
    Ok(items)
}

/// We never make two items with one name. If somebody else did, nobody knows which one is right.
fn only_one(mut items: Vec<Item<'_>>) -> Result<Option<Item<'_>>, Error> {
    let item = items.pop();
    if items.is_empty() {
        Ok(item)
    } else {
        Err(Error::NoResult)
    }
}

/// Drops the text of the service: it may repeat something that nobody should log.
fn meaning(error: Error) -> StoreError {
    let name = match &error {
        // The service offered the owner to unlock the keyring, and the owner did not.
        Error::Locked | Error::Prompt => return StoreError::Locked,
        Error::Zbus(zbus::Error::MethodError(name, ..)) => name.as_str(),
        Error::ZbusFdo(zbus::fdo::Error::AccessDenied(_)) => return StoreError::Denied,
        _ => return StoreError::Unavailable,
    };
    match name {
        "org.freedesktop.Secret.Error.IsLocked" => StoreError::Locked,
        "org.freedesktop.DBus.Error.AccessDenied" => StoreError::Denied,
        _ => StoreError::Unavailable,
    }
}

#[cfg(test)]
#[path = "../tests/support/mod.rs"]
mod support;

#[cfg(test)]
mod tests {
    use super::support::{Bus, start_keyring, wait_until};
    use super::*;

    /// The other tests of the store are in `tests/keyring.rs`. This lock has to come at one exact moment.
    #[test]
    fn a_lock_after_the_opening_does_not_make_the_keyring_empty() {
        let (bus, home) = (Bus::start(), tempfile::TempDir::new().unwrap());
        let program = bus.command("gnome-keyring-daemon", home.path());
        let _keyring = start_keyring(program, Some("the password of the login"));
        let store = SecretServiceStore::on_bus(bus.address.clone());
        wait_until("the keyring is open", || store.probe().is_ok());

        let found = store.with_keyring(async |service, keyring| {
            let attributes = HashMap::from([("name", "one")]);
            let item = keyring.create_item("test", attributes, b"marker", false, "text/plain");
            item.await?;
            assert_eq!(find(service, keyring, "one").await?.len(), 1);
            keyring.lock().await?;
            find(service, keyring, "one").await.map(|items| items.len())
        });
        assert_eq!(found, Err(StoreError::Locked));
    }
}
