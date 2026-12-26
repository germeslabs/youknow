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
        work: impl AsyncFnOnce(&Collection<'_>) -> Result<T, Error> + Send,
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
        work: impl AsyncFnOnce(&Collection<'_>) -> Result<T, Error>,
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
        work(&keyring).await.map_err(meaning)
    }
}

impl SecretItems for SecretServiceStore {
    fn probe(&self) -> Result<(), StoreError> {
        self.with_keyring(async |_| Ok(()))
    }

    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError> {
        self.with_keyring(async |keyring| {
            only_one(keyring.search_items(attributes(name)).await?)?;
            let label = format!("{LABEL}: {}", name.as_str());
            let kind = "application/octet-stream";
            keyring
                .create_item(&label, attributes(name), value.expose(), true, kind)
                .await?;
            Ok(())
        })
    }

    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError> {
        self.with_keyring(async |keyring| {
            match only_one(keyring.search_items(attributes(name)).await?)? {
                Some(item) => Ok(Some(Secret::new(item.get_secret().await?))),
                // A keyring that was locked in the meantime can find nothing too.
                None => keyring.ensure_unlocked().await.map(|()| None),
            }
        })
    }

    fn delete(&self, name: &ItemName) -> Result<(), StoreError> {
        self.with_keyring(async |keyring| {
            for item in keyring.search_items(attributes(name)).await? {
                item.delete().await?;
            }
            keyring.ensure_unlocked().await
        })
    }
}

fn attributes(name: &ItemName) -> HashMap<&str, &str> {
    HashMap::from([("xdg:schema", SCHEMA), ("name", name.as_str())])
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
