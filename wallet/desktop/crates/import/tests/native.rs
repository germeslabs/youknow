//! The import as the native host calls it, with made-up credentials, a store in memory and an owner played by the test.

use std::collections::VecDeque;
use std::future::Future;
use std::num::NonZeroU32;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};

use serde_json::json;
use tempfile::TempDir;
use youknow_wallet_host::{CredentialState, Credentials, ProfileKey, StoredProfile};
use youknow_wallet_import::native::{Dialogs, StoredCredentials, Wanted};
use youknow_wallet_import::store::StoreError;
use youknow_wallet_import::testing::{Marker, MemoryStore};
use youknow_wallet_import::{BuyerSecrets, ORIGINAL_FILES_WARNING};
use youknow_wallet_ipc::{Address, ErrorCode, Name};

/// Chooses the prepared files one after another, then closes the window.
#[derive(Clone, Default)]
struct Owner(Arc<Mutex<Played>>);
#[derive(Default)]
struct Played {
    files: VecDeque<PathBuf>,
    asked: Vec<Wanted>,
    told: Vec<String>,
    never_answers: bool,
    /// The owner looks at the window until this is notified.
    waits: Option<Arc<tokio::sync::Notify>>,
}
impl Dialogs for Owner {
    fn choose(&self, wanted: Wanted) -> Pin<Box<dyn Future<Output = Option<PathBuf>> + Send + '_>> {
        let mut played = self.0.lock().unwrap();
        played.asked.push(wanted);
        if played.never_answers {
            return Box::pin(std::future::pending());
        }
        let file = played.files.pop_front();
        let waits = played.waits.clone();
        Box::pin(async move {
            if let Some(waits) = waits {
                waits.notified().await;
            }
            file
        })
    }
    fn tell(&self, text: String) {
        self.0.lock().unwrap().told.push(text);
    }
}

struct Desk {
    folder: TempDir,
    owner: Owner,
    store: MemoryStore,
    credentials: StoredCredentials<MemoryStore>,
}

fn name(text: &str) -> Name {
    Name::try_from(text.to_owned()).unwrap()
}
fn wire_address(digits: &str) -> Address {
    Address::try_from(format!("0x{}", digits.repeat(20))).unwrap()
}
fn key(generation: u32) -> ProfileKey {
    ProfileKey {
        installation_id: name("one"),
        profile_id: name("buyer"),
        generation: NonZeroU32::new(generation).unwrap(),
    }
}

impl Desk {
    fn new() -> Self {
        let (owner, store) = (Owner::default(), MemoryStore::default());
        let dialogs = Box::new(owner.clone());
        Self {
            folder: tempfile::tempdir().unwrap(),
            credentials: StoredCredentials::new(name("one"), store.clone(), dialogs),
            owner,
            store,
        }
    }

    /// The owner chooses files with these contents.
    async fn import(&self, contents: &[&[u8]]) -> Result<ProfileKey, ErrorCode> {
        let paths = contents.iter().enumerate().map(|(index, content)| {
            let path = self.folder.path().join(format!("chosen-{index}"));
            std::fs::write(&path, content).unwrap();
            path
        });
        self.owner.0.lock().unwrap().files = paths.collect();
        self.credentials.import(&name("buyer")).await
    }

    async fn import_marker(&self, marker: &Marker) -> ProfileKey {
        let (key, secret) = (marker.key_file(), marker.wallet_secret_file());
        self.import(&[key.expose(), secret.expose()]).await.unwrap()
    }

    async fn state(&self) -> Result<CredentialState, ErrorCode> {
        self.credentials.state(&name("buyer")).await
    }

    fn take_told(&self) -> Vec<String> {
        std::mem::take(&mut self.owner.0.lock().unwrap().told)
    }
}

#[tokio::test]
async fn an_import_becomes_active_with_its_address_and_can_be_erased() {
    let desk = Desk::new();
    assert_eq!(desk.state().await, Ok(CredentialState::default()));

    let marker = Marker::new(1);
    let staged = desk.import_marker(&marker).await;
    assert_eq!(staged, key(1));
    let asked = desk.owner.0.lock().unwrap().asked.clone();
    assert_eq!(asked, [Wanted::KeyFile, Wanted::WalletSecretFile]);
    assert_eq!(desk.take_told(), [ORIGINAL_FILES_WARNING]);
    let chosen = std::fs::read(desk.folder.path().join("chosen-0")).unwrap();
    assert_eq!(chosen, marker.key_file().expose(), "the file is untouched");
    let state = desk.state().await.unwrap();
    assert_eq!((state.active, state.staged), (None, Some(key(1))));

    // Reading is enough to find the address, and signing has to wait for it.
    let key_id = marker.key_id.clone();
    let is_lent = desk
        .credentials
        .with_api_key(&staged, move |key| key.key_id.expose() == key_id.as_bytes());
    assert_eq!(is_lent.await, Ok(true));
    let signing = desk.credentials.with_buyer_secrets(&staged, |_| ());
    assert_eq!(signing.await, Err(ErrorCode::Unbound));

    desk.credentials
        .commit(&staged, &wire_address("aB"))
        .await
        .unwrap();
    let active = StoredProfile {
        profile: key(1),
        address: wire_address("ab"),
    };
    let state = desk.state().await.unwrap();
    assert_eq!((state.active, state.staged), (Some(active), None));
    // The code that starts the CLI has a clone.
    let clone = desk.credentials.clone();
    let signing = clone.with_buyer_secrets(&staged, move |secrets| marker.is_same(secrets));
    assert_eq!(signing.await, Ok(true));

    desk.credentials.erase(&staged).await.unwrap();
    assert_eq!(desk.state().await, Ok(CredentialState::default()));
    desk.credentials.erase(&staged).await.unwrap();
    let after = desk.credentials.with_api_key(&staged, |_| ()).await;
    assert_eq!(after, Err(ErrorCode::WalletNotConfigured));
}

#[tokio::test]
async fn one_buyer_file_needs_no_second_choice() {
    let desk = Desk::new();
    let marker = Marker::new(1);
    let file = format!(
        "CDP_KEY_ID={}\nCDP_KEY_SECRET={}\nCDP_WALLET_SECRET={}\n",
        marker.key_id, marker.key_secret, marker.wallet_secret
    );
    desk.import(&[file.as_bytes()]).await.unwrap();
    assert_eq!(desk.owner.0.lock().unwrap().asked, [Wanted::KeyFile]);
}

#[tokio::test]
async fn a_closed_window_or_a_wrong_file_changes_nothing() {
    let desk = Desk::new();
    let marker = Marker::new(1);
    let active = desk.import_marker(&marker).await;
    desk.credentials
        .commit(&active, &wire_address("ab"))
        .await
        .unwrap();
    let before = desk.state().await;
    desk.take_told();

    let key_file = marker.key_file();
    for closed in [&[][..], &[key_file.expose()]] {
        assert_eq!(desk.import(closed).await, Err(ErrorCode::Cancelled));
        assert!(desk.take_told().is_empty(), "the owner knows");
    }
    let too_large = vec![b'{'; 9_000];
    for (wrong, reason) in [
        (&[&b"hello"[..]][..], "expected format"),
        (&[key_file.expose(), key_file.expose()], "Wallet Secret"),
        (&[&too_large], "too large"),
        (&[&[b'1'; 64]], "wallet private key"),
    ] {
        assert_eq!(desk.import(wrong).await, Err(ErrorCode::InvalidRequest));
        let told = desk.take_told().join("\n");
        assert!(told.contains(reason), "{told}");
        assert!(!told.contains("chosen-"), "{told}");
        assert!(!told.contains(&marker.key_id[..8]), "{told}");
    }
    assert_eq!(desk.state().await, before);
}

#[tokio::test]
async fn a_blocked_store_answers_before_the_owner_looks_for_files() {
    let desk = Desk::new();
    let active = desk.import_marker(&Marker::new(1)).await;
    let asked = desk.owner.0.lock().unwrap().asked.len();
    for (error, code) in [
        (StoreError::Locked, ErrorCode::WalletLocked),
        (StoreError::Denied, ErrorCode::StorageUnavailable),
        (StoreError::Unavailable, ErrorCode::StorageUnavailable),
    ] {
        desk.store.block(error);
        assert_eq!(desk.import(&[]).await, Err(code));
        assert_eq!(desk.state().await, Err(code));
        let address = wire_address("ab");
        let commit = desk.credentials.commit(&active, &address).await;
        assert_eq!(commit, Err(code));
        assert_eq!(desk.credentials.erase(&active).await, Err(code));
        let reading = desk.credentials.with_api_key(&active, |_| ()).await;
        assert_eq!(reading, Err(code));
        desk.store.heal();
    }
    assert_eq!(desk.owner.0.lock().unwrap().asked.len(), asked);
}

#[tokio::test]
async fn a_damaged_set_is_named_so_that_it_can_be_replaced_or_erased() {
    let desk = Desk::new();
    let damaged = async |seed| {
        let profile = desk.import_marker(&Marker::new(seed)).await;
        let address = wire_address("ab");
        desk.credentials.commit(&profile, &address).await.unwrap();
        desk.store.remove("/wallet-secret");
        let state = desk.state().await.unwrap();
        assert!(state.is_damaged);
        assert_eq!(state.active.unwrap().profile, profile);
        profile
    };
    damaged(1).await;
    let second = damaged(2).await;
    assert_eq!(second, key(2));
    desk.credentials.erase(&second).await.unwrap();
    assert_eq!(desk.state().await, Ok(CredentialState::default()));
}

#[tokio::test]
async fn keys_that_could_not_be_deleted_are_reported_until_a_retry_deletes_them() {
    let desk = Desk::new();
    let first = desk.import_marker(&Marker::new(1)).await;
    let address = wire_address("ab");
    desk.credentials.commit(&first, &address).await.unwrap();
    let second = desk.import_marker(&Marker::new(2)).await;
    desk.store.refuse_deletions(true);
    desk.credentials.commit(&second, &address).await.unwrap();

    // The new set works all the same, and nothing can use the old one.
    let expected = CredentialState {
        active: Some(StoredProfile {
            profile: second.clone(),
            address: address.clone(),
        }),
        has_leftovers: true,
        ..CredentialState::default()
    };
    assert_eq!(desk.state().await, Ok(expected.clone()));
    let is_second = |secrets: &BuyerSecrets| Marker::new(2).is_same(secrets);
    let signing = desk.credentials.with_buyer_secrets(&second, is_second);
    assert_eq!(signing.await, Ok(true));
    let signing = desk.credentials.with_buyer_secrets(&first, |_| ());
    assert_eq!(signing.await, Err(ErrorCode::Unbound));
    // The service hears that something is left, and not what.
    assert_eq!(
        serde_json::to_value(&expected).unwrap(),
        json!({
            "active": { "profile": second, "address": address },
            "staged": null,
            "hasLeftovers": true,
        })
    );

    desk.store.refuse_deletions(false);
    let expected = CredentialState {
        has_leftovers: false,
        ..expected
    };
    assert_eq!(desk.state().await, Ok(expected));
    let names = desk.store.names();
    assert!(!names.iter().any(|name| name.contains("/1/")), "{names:?}");
    let signing = desk.credentials.with_buyer_secrets(&second, is_second);
    assert_eq!(signing.await, Ok(true));
}

#[tokio::test]
async fn a_second_window_is_not_opened_and_a_dropped_import_frees_the_first() {
    let desk = Desk::new();
    desk.owner.0.lock().unwrap().never_answers = true;
    let buyer = name("buyer");
    let mut open = desk.credentials.import(&buyer);
    // Until the window is open.
    while desk.owner.0.lock().unwrap().asked.is_empty() {
        tokio::select! {
            _ = &mut open => panic!("nobody has chosen a file"),
            () = tokio::task::yield_now() => {}
        }
    }
    let second = desk.credentials.import(&buyer).await;
    assert_eq!(second, Err(ErrorCode::OperationInProgress));
    // The wallet goes on meanwhile.
    assert_eq!(desk.state().await, Ok(CredentialState::default()));

    // The service has ended and started again.
    drop(open);
    desk.owner.0.lock().unwrap().never_answers = false;
    desk.import_marker(&Marker::new(1)).await;
}

#[tokio::test]
async fn a_file_chosen_before_a_deletion_is_not_saved_after_it() {
    let desk = Desk::new();
    let staged = desk.import_marker(&Marker::new(1)).await;
    desk.take_told();
    let chosen = Arc::new(tokio::sync::Notify::new());
    desk.owner.0.lock().unwrap().waits = Some(Arc::clone(&chosen));
    desk.owner.0.lock().unwrap().asked.clear();

    let marker = Marker::new(2);
    let delete_meanwhile = async {
        while desk.owner.0.lock().unwrap().asked.is_empty() {
            tokio::task::yield_now().await;
        }
        desk.credentials.erase(&staged).await.unwrap();
        desk.owner.0.lock().unwrap().waits = None;
        chosen.notify_one();
    };
    let (key_file, secret_file) = (marker.key_file(), marker.wallet_secret_file());
    let files = [key_file.expose(), secret_file.expose()];
    let (imported, ()) = tokio::join!(desk.import(&files), delete_meanwhile);
    assert_eq!(imported, Err(ErrorCode::Cancelled));
    assert!(desk.take_told().join("").contains("deleted while"));
    assert_eq!(desk.state().await, Ok(CredentialState::default()));
    // The next one counts again.
    desk.import_marker(&marker).await;
}

#[tokio::test]
async fn refuses_another_installation_and_an_unknown_generation() {
    let desk = Desk::new();
    let staged = desk.import_marker(&Marker::new(1)).await;
    let foreign = ProfileKey {
        installation_id: name("two"),
        ..staged.clone()
    };
    let address = wire_address("ab");
    for (profile, code) in [
        (&foreign, ErrorCode::Unbound),
        (&key(2), ErrorCode::Unbound),
    ] {
        assert_eq!(desk.credentials.commit(profile, &address).await, Err(code));
        let reading = desk.credentials.with_api_key(profile, |_| ()).await;
        assert_eq!(reading, Err(code));
    }
    assert_eq!(
        desk.credentials.erase(&foreign).await,
        Err(ErrorCode::Unbound)
    );
    // Would be the same item as `buyer` in a store that ignores the case.
    let other_case = desk.credentials.state(&name("Buyer")).await;
    assert_eq!(other_case, Err(ErrorCode::InvalidRequest));
    assert_eq!(desk.state().await.unwrap().staged, Some(staged));
}
