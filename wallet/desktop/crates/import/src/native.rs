//! Connects the import and the store to the native host, which does this work for the wallet service.
//!
//! The service gets a generation number, an address or the code of an error. What is wrong with a file is told to the
//! owner in a window of the system, so that neither the service nor the page hears of a file.

use std::future::Future;
use std::num::NonZeroU32;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use tokio::task::spawn_blocking;
use youknow_wallet_host::{CredentialState, Credentials, ProfileKey, Reply, StoredProfile};
use youknow_wallet_ipc::{Address as WireAddress, ErrorCode, Name};

use crate::source::{SourceError, read_selected_file};
use crate::store::{ProfileScope, SecretItems};
use crate::vault::{Address, Vault, VaultError};
use crate::{ApiKeySecret, BuyerSecrets, ORIGINAL_FILES_WARNING, Secret, parse};

impl From<VaultError> for ErrorCode {
    fn from(error: VaultError) -> Self {
        match error {
            VaultError::WalletLocked => Self::WalletLocked,
            VaultError::StorageUnavailable => Self::StorageUnavailable,
            VaultError::NotConfigured => Self::WalletNotConfigured,
            VaultError::OtherGeneration => Self::Unbound,
            VaultError::DeletePending => Self::DeletePending,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wanted {
    /// The API key of the Portal, or the buyer file, which has everything.
    KeyFile,
    WalletSecretFile,
}

/// Windows of the system. The page has no part in them: a path or a text about a file never reaches it.
pub trait Dialogs: Send + Sync {
    /// `None` when the owner closes the window.
    fn choose(&self, wanted: Wanted) -> Pin<Box<dyn Future<Output = Option<PathBuf>> + Send + '_>>;
    /// Does not wait until the owner has read it.
    fn tell(&self, text: String);
}

/// The credentials of this installation. Clones are the same store: one goes to the host, another to the code that
/// starts the Coinbase CLI.
pub struct StoredCredentials<S>(Arc<Inner<S>>);

struct Inner<S> {
    installation_id: Name,
    /// A vault does not coordinate several writers, so there is one at a time.
    store: Mutex<S>,
    dialogs: Box<dyn Dialogs>,
    /// Held while the owner chooses files.
    choosing: tokio::sync::Mutex<()>,
    /// How often a deletion was asked for. An import that began before the last one saves nothing. Changed and compared
    /// only while the store is locked, so that the two cannot pass each other.
    deletions: Arc<AtomicU64>,
}

impl<S> Clone for StoredCredentials<S> {
    fn clone(&self) -> Self {
        Self(Arc::clone(&self.0))
    }
}

type Outcome<T> = Result<T, ErrorCode>;

const DELETED_MEANWHILE: &str = "Nothing was imported: the wallet was deleted while you chose the files. Start the import again if you want it.";

impl<S: SecretItems + Send + 'static> StoredCredentials<S> {
    /// Does not touch the store.
    pub fn new(installation_id: Name, store: S, dialogs: Box<dyn Dialogs>) -> Self {
        Self(Arc::new(Inner {
            installation_id,
            store: Mutex::new(store),
            dialogs,
            choosing: tokio::sync::Mutex::default(),
            deletions: Arc::default(),
        }))
    }

    /// Lends the API key to `read`, which starts the CLI with it. The store waits meanwhile, so `read` has to be short.
    pub async fn with_api_key<T: Send + 'static>(
        &self,
        profile: &ProfileKey,
        read: impl FnOnce(&ApiKeySecret) -> T + Send + 'static,
    ) -> Outcome<T> {
        let generation = self.generation_of(profile)?;
        self.with_vault(&profile.profile_id, move |vault| {
            vault.with_api_key(generation, read)
        })
        .await
    }

    /// Lends the complete active set for one signature, under the same rule.
    pub async fn with_buyer_secrets<T: Send + 'static>(
        &self,
        profile: &ProfileKey,
        sign: impl FnOnce(&BuyerSecrets) -> T + Send + 'static,
    ) -> Outcome<T> {
        let generation = self.generation_of(profile)?;
        self.with_vault(&profile.profile_id, move |vault| {
            vault.with_buyer_secrets(generation, sign)
        })
        .await
    }

    /// Runs on a thread of its own, because a store can take seconds to answer.
    async fn with_vault<T: Send + 'static>(
        &self,
        profile_id: &Name,
        work: impl FnOnce(&mut Vault<&S>) -> Result<T, VaultError> + Send + 'static,
    ) -> Outcome<T> {
        let scope = ProfileScope::new(self.0.installation_id.as_str(), profile_id.as_str())
            .map_err(|_| ErrorCode::InvalidRequest)?;
        let inner = Arc::clone(&self.0);
        blocking(move || {
            // The store itself is what counts, and the vault reads it again each time.
            let store = inner.store.lock().unwrap_or_else(PoisonError::into_inner);
            work(&mut Vault::new(&*store, scope)).map_err(ErrorCode::from)
        })
        .await?
    }

    fn generation_of(&self, profile: &ProfileKey) -> Outcome<u64> {
        if profile.installation_id == self.0.installation_id {
            Ok(profile.generation.get().into())
        } else {
            Err(ErrorCode::Unbound)
        }
    }

    fn key(&self, profile_id: &Name, generation: u64) -> Outcome<ProfileKey> {
        let generation = u32::try_from(generation).ok().and_then(NonZeroU32::new);
        Ok(ProfileKey {
            installation_id: self.0.installation_id.clone(),
            profile_id: profile_id.clone(),
            generation: generation.ok_or(ErrorCode::StorageUnavailable)?,
        })
    }

    async fn read_state(&self, profile_id: &Name) -> Outcome<CredentialState> {
        let status = self.with_vault(profile_id, |vault| vault.reopen()).await?;
        let active = match status.active {
            Some(active) => Some(StoredProfile {
                profile: self.key(profile_id, active.generation)?,
                address: WireAddress::try_from(active.address.as_str().to_owned())
                    .map_err(|_| ErrorCode::Internal)?,
            }),
            None => None,
        };
        let staged = status
            .staged
            .map(|generation| self.key(profile_id, generation));
        Ok(CredentialState {
            active,
            staged: staged.transpose()?,
            is_damaged: status.is_damaged,
            has_leftovers: status.has_leftovers,
        })
    }

    async fn import_files(&self, profile_id: &Name) -> Outcome<ProfileKey> {
        let Ok(_choosing) = self.0.choosing.try_lock() else {
            return Err(ErrorCode::OperationInProgress);
        };
        // The owner should not look for files when they cannot be stored.
        let deletions = Arc::clone(&self.0.deletions);
        let begun = self
            .with_vault(profile_id, move |vault| {
                vault.probe()?;
                Ok(deletions.load(Ordering::SeqCst))
            })
            .await?;
        let secrets = match self.choose_secrets().await? {
            Ok(secrets) => secrets,
            Err(problem) => {
                self.0
                    .dialogs
                    .tell(format!("Nothing was imported: {problem}."));
                return Err(ErrorCode::InvalidRequest);
            }
        };
        let deletions = Arc::clone(&self.0.deletions);
        let staged = self
            .with_vault(profile_id, move |vault| {
                if deletions.load(Ordering::SeqCst) == begun {
                    vault.stage(&secrets).map(Some)
                } else {
                    Ok(None)
                }
            })
            .await?;
        let Some(generation) = staged else {
            self.0.dialogs.tell(DELETED_MEANWHILE.to_owned());
            return Err(ErrorCode::Cancelled);
        };
        self.0.dialogs.tell(ORIGINAL_FILES_WARNING.to_owned());
        self.key(profile_id, generation)
    }

    /// The inner error is for the owner only.
    async fn choose_secrets(&self) -> Outcome<Result<BuyerSecrets, String>> {
        let first = match self.choose(Wanted::KeyFile).await? {
            Ok(file) => file,
            Err(error) => return Ok(Err(error.to_string())),
        };
        let parsed = if parse::is_portal_key_file(&first) {
            match self.choose(Wanted::WalletSecretFile).await? {
                Ok(second) => parse::portal_files(&first, &second),
                Err(error) => return Ok(Err(error.to_string())),
            }
        } else {
            parse::buyer_file(&first)
        };
        Ok(parsed.map_err(|error| error.to_string()))
    }

    async fn choose(&self, wanted: Wanted) -> Outcome<Result<Secret, SourceError>> {
        let path = self.0.dialogs.choose(wanted).await;
        let path = path.ok_or(ErrorCode::Cancelled)?;
        blocking(move || read_selected_file(&path)).await
    }
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Outcome<T> {
    spawn_blocking(work).await.map_err(|_| ErrorCode::Internal)
}

impl<S: SecretItems + Send + 'static> Credentials for StoredCredentials<S> {
    fn state<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, CredentialState> {
        Box::pin(self.read_state(profile_id))
    }

    fn import<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, ProfileKey> {
        Box::pin(self.import_files(profile_id))
    }

    fn commit<'a>(&'a self, profile: &'a ProfileKey, address: &'a WireAddress) -> Reply<'a, ()> {
        Box::pin(async move {
            let generation = self.generation_of(profile)?;
            let address = Address::new(address.as_str()).map_err(|_| ErrorCode::InvalidRequest)?;
            self.with_vault(&profile.profile_id, move |vault| {
                vault.commit(generation, address).map(drop)
            })
            .await
        })
    }

    fn erase<'a>(&'a self, profile: &'a ProfileKey) -> Reply<'a, ()> {
        Box::pin(async move {
            let generation = self.generation_of(profile)?;
            let deletions = Arc::clone(&self.0.deletions);
            self.with_vault(&profile.profile_id, move |vault| {
                deletions.fetch_add(1, Ordering::SeqCst);
                vault.erase_generation(generation)
            })
            .await
        })
    }
}
