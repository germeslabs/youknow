//! One complete set of credentials for a profile, replaced as a whole.
//!
//! Every import gets a new generation with its own names in the store. A small manifest says which generation is active,
//! which one is staged and which ones are being deleted. The manifest is written before the first credential of a
//! generation and after the last one is deleted, so an interruption cannot leave a credential that nobody knows about.
//! Changing the active generation is a single write of the manifest. A copy of it is written before each change, for the
//! case that the manifest is damaged later.
//!
//! Nothing is cached: every use reads the store again, so a store that was locked meanwhile stops the use.
//! One process owns a profile. The vault does not coordinate several writers.

use sha2::{Digest, Sha256};
use thiserror::Error;

use crate::store::{ItemName, Part, ProfileScope, SecretItems, StoreError};
use crate::{ApiKeySecret, BuyerSecrets, Secret};

/// Only its code goes to the wallet service, see `native.rs`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum VaultError {
    #[error("the credential store is locked")]
    WalletLocked,
    /// Also when a stored part is missing or damaged. Another import is the way out.
    #[error("the credential store cannot be used or its content is damaged")]
    StorageUnavailable,
    #[error("no wallet is connected")]
    NotConfigured,
    /// The profile was imported again, disconnected or not confirmed yet.
    #[error("this generation of the profile is not in use")]
    OtherGeneration,
    #[error("not everything is deleted yet")]
    DeletePending,
}

impl From<StoreError> for VaultError {
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::Locked => Self::WalletLocked,
            StoreError::Denied | StoreError::Unavailable => Self::StorageUnavailable,
        }
    }
}

type Outcome<T> = Result<T, VaultError>;

/// The address that the owner chose, in lower case.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Address(String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("an address is 0x and 40 hexadecimal digits")]
pub struct InvalidAddress;

impl Address {
    pub fn new(address: &str) -> Result<Self, InvalidAddress> {
        let digits = address.strip_prefix("0x").ok_or(InvalidAddress)?;
        if digits.len() == 40 && digits.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            Ok(Self(address.to_ascii_lowercase()))
        } else {
            Err(InvalidAddress)
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Safe to show and to log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Active {
    pub generation: u64,
    pub address: Address,
}

/// Safe to show and to log.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Status {
    pub active: Option<Active>,
    /// A complete set that waits until the owner has confirmed an address.
    pub staged: Option<u64>,
    /// Parts of an old or a failed import are still in the store. The next call tries again.
    pub has_leftovers: bool,
    /// The store works, but a part of the active set is missing or damaged. A new import replaces the set, and
    /// [`Vault::erase`] deletes it. Only [`Vault::reopen`] checks this.
    pub is_damaged: bool,
}

pub struct Vault<S> {
    store: S,
    scope: ProfileScope,
}

impl<S: SecretItems> Vault<S> {
    /// Does not touch the store.
    pub fn new(store: S, scope: ProfileScope) -> Self {
        Self { store, scope }
    }

    /// Whether the store can be used now.
    pub fn probe(&self) -> Outcome<()> {
        Ok(self.store.probe()?)
    }

    /// Call it when the service starts and after an unlock. Finishes what was interrupted and checks whether the active
    /// set is complete.
    pub fn reopen(&mut self) -> Outcome<Status> {
        self.store.probe()?;
        let mut manifest = self.load()?;
        self.repair(&manifest)?;
        if manifest.staged.is_some_and(|staged| !staged.is_complete) {
            manifest.abandon_staged();
        }
        // Without a set nobody would hear of what is left, and it would look as if there were no wallet.
        manifest.is_erasing |= manifest.is_empty() && !manifest.leftovers.is_empty();
        // Leftovers do not make a complete active set unusable, and the status reports them.
        let cleaned = self.clean(&mut manifest);
        if manifest.is_erasing {
            cleaned?;
        }
        let is_damaged = match &manifest.active {
            Some(active) => !self.is_whole(active.generation)?,
            None => false,
        };
        Ok(Status {
            is_damaged,
            ..manifest.status()
        })
    }

    /// Saves a complete set next to the active one and reads it back. An earlier staged set is dropped. The returned
    /// generation can only read accounts until [`Self::commit`].
    pub fn stage(&mut self, secrets: &BuyerSecrets) -> Outcome<u64> {
        self.store.probe()?;
        let mut manifest = self.load()?;
        if manifest.is_erasing {
            return Err(VaultError::DeletePending);
        }
        manifest.abandon_staged();
        // A store that cannot delete must not collect one set after another.
        self.clean(&mut manifest)?;

        let generation = manifest
            .last_generation
            .checked_add(1)
            .ok_or(VaultError::StorageUnavailable)?;
        manifest.last_generation = generation;
        manifest.staged = Some(Staged {
            generation,
            is_complete: false,
        });
        let staged = self
            .save(&manifest)
            .and_then(|()| self.write_parts(generation, secrets))
            .and_then(|()| {
                manifest.staged = Some(Staged {
                    generation,
                    is_complete: true,
                });
                self.save(&manifest)
            });
        if let Err(error) = staged {
            manifest.abandon_staged();
            // When this fails too, the manifest in the store still names the parts, and the next call deletes them.
            let _ = self.clean(&mut manifest);
            return Err(error);
        }
        Ok(generation)
    }

    /// Makes the staged set the active one after Coinbase has confirmed the address with it. The caller drops every
    /// approval of the old generation. After an error ask [`Self::reopen`] which generation is active.
    pub fn commit(&mut self, generation: u64, address: Address) -> Outcome<Status> {
        let mut manifest = self.load()?;
        let active = Active {
            generation,
            address,
        };
        if manifest.active.as_ref() == Some(&active) {
            return Ok(manifest.status());
        }
        if manifest.staged
            != Some(Staged {
                generation,
                is_complete: true,
            })
        {
            return Err(VaultError::OtherGeneration);
        }
        self.read_all(generation)?;
        manifest.staged = None;
        if let Some(old) = manifest.active.replace(active) {
            manifest.leftovers.push(old.generation);
        }
        self.save(&manifest)?;
        // The new set is active from here on, whether or not the old one can be deleted now.
        let _ = self.clean(&mut manifest);
        Ok(manifest.status())
    }

    /// The owner cancelled, or Coinbase did not accept the staged set. The active set stays.
    pub fn discard_staged(&mut self) -> Outcome<Status> {
        let mut manifest = self.load()?;
        manifest.abandon_staged();
        self.clean(&mut manifest)?;
        Ok(manifest.status())
    }

    /// Lends the API key, without the Wallet Secret, and clears it afterwards. Works for a staged set too, because the
    /// owner chooses the address with it. The result of `read` must not contain the key.
    pub fn with_api_key<T>(
        &self,
        generation: u64,
        read: impl FnOnce(&ApiKeySecret) -> T,
    ) -> Outcome<T> {
        let manifest = self.load()?;
        if manifest.staged
            != Some(Staged {
                generation,
                is_complete: true,
            })
        {
            manifest.require_active(generation)?;
        }
        Ok(read(&self.read_api_key(generation)?))
    }

    /// Lends the complete set for one signature and clears it afterwards. The result of `sign` must not contain it.
    pub fn with_buyer_secrets<T>(
        &self,
        generation: u64,
        sign: impl FnOnce(&BuyerSecrets) -> T,
    ) -> Outcome<T> {
        self.load()?.require_active(generation)?;
        Ok(sign(&self.read_all(generation)?))
    }

    /// Stops every use first, then deletes the staged and the active parts and checks that they are gone. What remains is
    /// the manifest with the last generation number, so that an old approval never fits a later import.
    /// After [`VaultError::DeletePending`] call it again, also after a restart.
    pub fn erase(&mut self) -> Outcome<()> {
        let mut manifest = self.load()?;
        manifest.abandon_staged();
        if let Some(active) = manifest.active.take() {
            manifest.leftovers.push(active.generation);
        }
        if manifest.leftovers.is_empty() && !manifest.is_erasing {
            return Ok(());
        }
        manifest.is_erasing = true;
        self.save(&manifest)?;
        self.clean(&mut manifest)
    }

    /// Deletes one import. That of the active set turns the profile off, see [`Self::erase`]. Succeeds only when the parts
    /// are gone, also for a generation that was deleted before.
    pub fn erase_generation(&mut self, generation: u64) -> Outcome<()> {
        let mut manifest = self.load()?;
        if manifest
            .active
            .as_ref()
            .is_some_and(|active| active.generation == generation)
        {
            return self.erase();
        }
        if manifest
            .staged
            .is_some_and(|staged| staged.generation == generation)
        {
            manifest.abandon_staged();
        }
        // The last set is gone: only a deletion of the whole profile is remembered until it has succeeded.
        if manifest.is_empty() || manifest.is_erasing {
            self.erase()
        } else {
            self.clean(&mut manifest)
        }
    }

    /// Deletes the leftovers and saves the manifest before and after. In an erased profile a failure is `DeletePending`.
    fn clean(&self, manifest: &mut Manifest) -> Outcome<()> {
        if manifest.leftovers.is_empty() && !manifest.is_erasing {
            return Ok(());
        }
        let cleaned = self.save(manifest).and_then(|()| {
            for &generation in &manifest.leftovers {
                for part in Part::ALL {
                    let name = self.scope.part(generation, part);
                    self.store.delete(&name)?;
                    if self.store.get(&name)?.is_some() {
                        return Err(VaultError::StorageUnavailable);
                    }
                }
            }
            let done = Manifest {
                leftovers: Vec::new(),
                is_erasing: false,
                ..manifest.clone()
            };
            self.save(&done)?;
            *manifest = done;
            Ok(())
        });
        cleaned.map_err(|error| {
            if manifest.is_erasing {
                VaultError::DeletePending
            } else {
                error
            }
        })
    }

    fn write_parts(&self, generation: u64, secrets: &BuyerSecrets) -> Outcome<()> {
        let parts = Part::ALL.map(|part| {
            let value = match part {
                Part::KeyId => &secrets.api_key.key_id,
                Part::KeySecret => &secrets.api_key.key_secret,
                Part::WalletSecret => &secrets.wallet_secret,
            };
            (self.scope.part(generation, part), value)
        });
        for (name, value) in &parts {
            self.store.put(name, &seal(name, value.expose()))?;
        }
        for (name, value) in &parts {
            if !self.read(name)?.is_some_and(|stored| stored.is_same(value)) {
                return Err(VaultError::StorageUnavailable);
            }
        }
        Ok(())
    }

    fn read_all(&self, generation: u64) -> Outcome<BuyerSecrets> {
        Ok(BuyerSecrets {
            api_key: self.read_api_key(generation)?,
            wallet_secret: self.read_part(generation, Part::WalletSecret)?,
        })
    }

    /// An error means that the store does not work, which says nothing about the set.
    fn is_whole(&self, generation: u64) -> Outcome<bool> {
        let mut is_whole = true;
        for part in Part::ALL {
            let name = self.scope.part(generation, part);
            let stored = self.store.get(&name)?;
            is_whole &= stored.is_some_and(|sealed| open(&name, &sealed).is_some());
        }
        Ok(is_whole)
    }

    fn read_api_key(&self, generation: u64) -> Outcome<ApiKeySecret> {
        Ok(ApiKeySecret {
            key_id: self.read_part(generation, Part::KeyId)?,
            key_secret: self.read_part(generation, Part::KeySecret)?,
        })
    }

    fn read_part(&self, generation: u64, part: Part) -> Outcome<Secret> {
        self.read(&self.scope.part(generation, part))?
            .ok_or(VaultError::StorageUnavailable)
    }

    fn read(&self, name: &ItemName) -> Outcome<Option<Secret>> {
        match self.store.get(name)? {
            Some(sealed) => open(name, &sealed)
                .map(Some)
                .ok_or(VaultError::StorageUnavailable),
            None => Ok(None),
        }
    }

    /// The copy counts only when the manifest is missing or damaged. When neither can be read, that is an error and
    /// nothing is replaced: they may name credentials that are still in the store.
    fn load(&self) -> Outcome<Manifest> {
        let manifest = self.read_manifest(&self.scope.manifest())?;
        if let Stored::Whole(manifest) = manifest {
            return Ok(manifest);
        }
        match (manifest, self.read_manifest(&self.scope.manifest_copy())?) {
            (_, Stored::Whole(copy)) => Ok(copy),
            (Stored::Missing, Stored::Missing) => Ok(Manifest::default()),
            _ => Err(VaultError::StorageUnavailable),
        }
    }

    /// Writes both again when one of them is missing, damaged or older.
    fn repair(&self, manifest: &Manifest) -> Outcome<()> {
        for name in [self.scope.manifest(), self.scope.manifest_copy()] {
            let is_same = match self.read_manifest(&name)? {
                Stored::Whole(stored) => stored == *manifest,
                Stored::Missing => *manifest == Manifest::default(),
                Stored::Damaged => false,
            };
            if !is_same {
                // The one that is left is enough to go on.
                let _ = self.save(manifest);
                break;
            }
        }
        Ok(())
    }

    fn read_manifest(&self, name: &ItemName) -> Outcome<Stored> {
        Ok(match self.store.get(name)? {
            Some(sealed) => open(name, &sealed)
                .and_then(|bytes| Manifest::decode(bytes.expose()))
                .map_or(Stored::Damaged, Stored::Whole),
            None => Stored::Missing,
        })
    }

    /// The copy goes first, so it is never older than the manifest. It can be one step ahead after an interruption, and
    /// every step is safe to go on from: parts are named before they are written and until they are deleted.
    fn save(&self, manifest: &Manifest) -> Outcome<()> {
        self.save_as(&self.scope.manifest_copy(), manifest)?;
        self.save_as(&self.scope.manifest(), manifest)
    }

    /// Believes the store, not its answer: a write can succeed and still report an error, and the other way round.
    fn save_as(&self, name: &ItemName, manifest: &Manifest) -> Outcome<()> {
        let written = self
            .store
            .put(name, &seal(name, manifest.encode().as_bytes()));
        match self.read_manifest(name)? {
            Stored::Whole(stored) if stored == *manifest => Ok(()),
            _ => Err(written.map_or_else(VaultError::from, |()| VaultError::StorageUnavailable)),
        }
    }
}

enum Stored {
    Whole(Manifest),
    Missing,
    Damaged,
}

const SEAL_BYTES: usize = 32;

/// Puts a checksum over the name and the value in front of the value. It finds damage and a value under a wrong name. It
/// does not protect against somebody who can write to the store.
fn seal(name: &ItemName, value: &[u8]) -> Secret {
    let mut sealed = Vec::with_capacity(SEAL_BYTES + value.len());
    sealed.extend_from_slice(&checksum(name, value));
    sealed.extend_from_slice(value);
    Secret::new(sealed)
}

fn open(name: &ItemName, sealed: &Secret) -> Option<Secret> {
    let (sum, value) = sealed.expose().split_at_checked(SEAL_BYTES)?;
    (sum == checksum(name, value)).then(|| Secret::new(value.to_vec()))
}

fn checksum(name: &ItemName, value: &[u8]) -> [u8; SEAL_BYTES] {
    let mut hash = Sha256::new();
    hash.update(name.as_str());
    hash.update([0]);
    hash.update(value);
    hash.finalize().into()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Staged {
    generation: u64,
    is_complete: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Manifest {
    last_generation: u64,
    active: Option<Active>,
    staged: Option<Staged>,
    /// Generations to delete, never the active or the staged one.
    leftovers: Vec<u64>,
    /// Set by `erase` until everything is gone.
    is_erasing: bool,
}

const MANIFEST_VERSION: &str = "youknow-wallet-manifest 1";

impl Manifest {
    /// Has no set that could be used now or after another step of the owner.
    fn is_empty(&self) -> bool {
        self.active.is_none() && self.staged.is_none()
    }

    fn abandon_staged(&mut self) {
        if let Some(staged) = self.staged.take() {
            self.leftovers.push(staged.generation);
        }
    }

    fn require_active(&self, generation: u64) -> Outcome<()> {
        match &self.active {
            Some(active) if active.generation == generation => Ok(()),
            None if self.is_erasing => Err(VaultError::DeletePending),
            None if self.staged.is_none() => Err(VaultError::NotConfigured),
            _ => Err(VaultError::OtherGeneration),
        }
    }

    fn status(&self) -> Status {
        Status {
            active: self.active.clone(),
            staged: self
                .staged
                .filter(|staged| staged.is_complete)
                .map(|staged| staged.generation),
            has_leftovers: !self.leftovers.is_empty(),
            is_damaged: false,
        }
    }

    /// One fact on a line, always in the same order.
    fn encode(&self) -> String {
        let mut lines = vec![
            MANIFEST_VERSION.to_owned(),
            format!("last {}", self.last_generation),
        ];
        if let Some(active) = &self.active {
            lines.push(format!(
                "active {} {}",
                active.generation,
                active.address.as_str()
            ));
        }
        if let Some(staged) = self.staged {
            let state = if staged.is_complete {
                "complete"
            } else {
                "writing"
            };
            lines.push(format!("staged {} {state}", staged.generation));
        }
        lines.extend(
            self.leftovers
                .iter()
                .map(|generation| format!("delete {generation}")),
        );
        if self.is_erasing {
            lines.push("erasing".to_owned());
        }
        lines.join("\n")
    }

    fn decode(bytes: &[u8]) -> Option<Self> {
        let text = std::str::from_utf8(bytes).ok()?;
        let mut manifest = Self::default();
        for line in text
            .strip_prefix(MANIFEST_VERSION)?
            .strip_prefix('\n')?
            .split('\n')
        {
            match line.split(' ').collect::<Vec<_>>()[..] {
                ["last", generation] => manifest.last_generation = generation.parse().ok()?,
                ["active", generation, address] => {
                    let address = Address::new(address).ok()?;
                    manifest.active = Some(Active {
                        generation: generation.parse().ok()?,
                        address,
                    });
                }
                ["staged", generation, state @ ("complete" | "writing")] => {
                    manifest.staged = Some(Staged {
                        generation: generation.parse().ok()?,
                        is_complete: state == "complete",
                    });
                }
                ["delete", generation] => manifest.leftovers.push(generation.parse().ok()?),
                ["erasing"] => manifest.is_erasing = true,
                _ => return None,
            }
        }
        // Refuses repeated lines, another order and other spellings of a number.
        (manifest.encode() == text).then_some(manifest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_manifest_survives_and_other_text_is_refused() {
        let manifest = Manifest {
            last_generation: 9,
            active: Some(Active {
                generation: 7,
                address: Address::new(&format!("0x{}", "Ab".repeat(20))).unwrap(),
            }),
            staged: Some(Staged {
                generation: 9,
                is_complete: true,
            }),
            leftovers: vec![6, 8],
            is_erasing: false,
        };
        let text = manifest.encode();
        assert_eq!(Manifest::decode(text.as_bytes()), Some(manifest));
        for damaged in [
            String::new(),
            MANIFEST_VERSION.to_owned(),
            text.replace("manifest 1", "manifest 2"),
            text.replace("last 9", "last 09"),
            text.replace("complete", "done"),
            format!("{text}\nlast 9"),
            format!("{text}\n"),
        ] {
            assert_eq!(Manifest::decode(damaged.as_bytes()), None, "{damaged}");
        }
    }
}
