//! What the credential store of an operating system has to do for [`crate::vault`]. The adapters live elsewhere, and each
//! of them has to pass `testing::check_adapter`.

use std::fmt;

use thiserror::Error;

use crate::Secret;

/// The first release has one role and one network. They are part of every name, so that a set for another role or network
/// could never be read as this one.
const SCOPE: &str = "markets.youknow.wallet/buyer/84532";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum StoreError {
    /// The owner can unlock it.
    #[error("the credential store is locked")]
    Locked,
    #[error("the credential store refused access")]
    Denied,
    #[error("the credential store does not work")]
    Unavailable,
}

/// Named values in the store of the signed-in user, closed to other applications as far as the system allows.
///
/// An adapter returns an error when it cannot do its work. It never falls back to a file, to memory, to the environment
/// or to another store, and it never puts a value into an error or a log.
pub trait SecretItems {
    /// Finds out without a change whether the store can be used now.
    fn probe(&self) -> Result<(), StoreError>;
    /// Creates or replaces one value. Another reader sees the old value or the new one, never a mixture or nothing.
    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError>;
    /// `None` only when the store works and has no such value.
    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError>;
    /// Succeeds also when there is no such value.
    fn delete(&self, name: &ItemName) -> Result<(), StoreError>;
}

impl<S: SecretItems> SecretItems for &S {
    fn probe(&self) -> Result<(), StoreError> {
        (**self).probe()
    }
    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError> {
        (**self).put(name, value)
    }
    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError> {
        (**self).get(name)
    }
    fn delete(&self, name: &ItemName) -> Result<(), StoreError> {
        (**self).delete(name)
    }
}

/// Values of up to this size have to fit. The limit of the Windows Credential Manager is 2560 bytes.
pub const MAX_ITEM_BYTES: usize = 2_000;

/// The profile in the credential store: one installation, one profile. Neither part is a secret.
#[derive(Clone, PartialEq, Eq)]
pub struct ProfileScope(String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("an installation or profile id has 1 to 64 letters, digits or hyphens")]
pub struct InvalidId;

impl ProfileScope {
    pub fn new(installation_id: &str, profile_id: &str) -> Result<Self, InvalidId> {
        // Letters of both cases would be the same name in a store that ignores the case.
        let is_valid = |id: &str| {
            (1..=64).contains(&id.len())
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        };
        if is_valid(installation_id) && is_valid(profile_id) {
            Ok(Self(format!("{SCOPE}/{installation_id}/{profile_id}")))
        } else {
            Err(InvalidId)
        }
    }

    pub(crate) fn manifest(&self) -> ItemName {
        ItemName(format!("{}/manifest", self.0))
    }

    pub(crate) fn manifest_copy(&self) -> ItemName {
        ItemName(format!("{}/manifest-copy", self.0))
    }

    pub(crate) fn part(&self, generation: u64, part: Part) -> ItemName {
        ItemName(format!("{}/{generation}/{}", self.0, part.name()))
    }
}

impl fmt::Debug for ProfileScope {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum Part {
    KeyId,
    KeySecret,
    WalletSecret,
}

impl Part {
    pub(crate) const ALL: [Self; 3] = [Self::KeyId, Self::KeySecret, Self::WalletSecret];

    fn name(self) -> &'static str {
        match self {
            Self::KeyId => "key-id",
            Self::KeySecret => "key-secret",
            Self::WalletSecret => "wallet-secret",
        }
    }
}

/// Lowercase letters, digits, `.`, `-` and `/`. Not a secret.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct ItemName(String);

impl ItemName {
    pub fn as_str(&self) -> &str {
        &self.0
    }

    #[cfg(feature = "testing")]
    pub(crate) fn for_check(name: &str) -> Self {
        Self(format!("{SCOPE}/adapter-check/{name}"))
    }
}
