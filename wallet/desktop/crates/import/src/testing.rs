//! For tests only: made-up credentials, a store in memory that fails on demand, and the checks for a real adapter.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use base64ct::{Base64, Encoding};
use ed25519_dalek::SigningKey;
use p256::SecretKey;
use p256::pkcs8::{EncodePrivateKey, LineEnding};

use crate::store::{ItemName, MAX_ITEM_BYTES, ProfileScope, SecretItems, StoreError};
use crate::vault::{Address, Vault, VaultError};
use crate::{BuyerSecrets, Secret, parse};

/// Credentials of the right shape that belong to nobody. Different seeds give different sets.
pub struct Marker {
    pub key_id: String,
    pub key_secret: String,
    /// An older kind of API key secret.
    pub ecdsa_pem: String,
    pub wallet_secret: String,
}

impl Marker {
    /// `seed` is from 1 to 255.
    pub fn new(seed: u8) -> Self {
        let on_curve = SecretKey::from_slice(&[seed; 32]).expect("a small number is a valid key");
        let wallet = on_curve.to_pkcs8_der().expect("encodes");
        Self {
            key_id: format!("{seed:08x}-1111-4222-8333-444444444444"),
            key_secret: Base64::encode_string(
                &SigningKey::from_bytes(&[seed; 32]).to_keypair_bytes(),
            ),
            ecdsa_pem: on_curve
                .to_sec1_pem(LineEnding::LF)
                .expect("encodes")
                .to_string(),
            wallet_secret: Base64::encode_string(wallet.as_bytes()),
        }
    }

    pub fn key_file(&self) -> Secret {
        text(&format!(
            r#"{{"id": "{}", "privateKey": "{}"}}"#,
            self.key_id, self.key_secret
        ))
    }

    pub fn wallet_secret_file(&self) -> Secret {
        text(&self.wallet_secret)
    }

    pub fn secrets(&self) -> BuyerSecrets {
        parse::portal_files(&self.key_file(), &self.wallet_secret_file())
            .expect("a marker is valid")
    }

    pub fn is_same(&self, secrets: &BuyerSecrets) -> bool {
        secrets.api_key().key_id.expose() == self.key_id.as_bytes()
            && secrets.api_key().key_secret.expose() == self.key_secret.as_bytes()
            && secrets.wallet_secret().expose() == self.wallet_secret.as_bytes()
    }
}

pub fn text(value: &str) -> Secret {
    Secret::new(value.as_bytes().to_vec())
}

pub fn address(digit: char) -> Address {
    Address::new(&format!("0x{}", digit.to_string().repeat(40))).expect("a hexadecimal digit")
}

/// What goes wrong at one call of the store.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fault {
    /// The call does nothing and fails, later calls work.
    Fails(StoreError),
    /// The call does its work and still reports an error.
    WorksButFails(StoreError),
    /// A write reports success and does nothing. A read works: see the promise of [`SecretItems::get`].
    Lost,
    /// The process stops before the call: nothing works until [`MemoryStore::heal`].
    StopsBefore,
    /// The process stops right after the call.
    StopsAfter,
}

#[derive(Default)]
struct Memory {
    items: BTreeMap<ItemName, Vec<u8>>,
    calls: usize,
    fault: Option<(usize, Fault)>,
    blocked: Option<StoreError>,
    keeps_everything: bool,
}

/// Clones share the content, as two openings of one real store do.
#[derive(Clone, Default)]
pub struct MemoryStore(Arc<Mutex<Memory>>);

impl MemoryStore {
    fn memory(&self) -> MutexGuard<'_, Memory> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Lets the call with this number go wrong, counted from now and from zero.
    pub fn fail_at(&self, call: usize, fault: Fault) {
        let mut memory = self.memory();
        memory.calls = 0;
        memory.fault = Some((call, fault));
    }

    /// Every call fails until [`Self::heal`].
    pub fn block(&self, error: StoreError) {
        self.memory().blocked = Some(error);
    }

    /// Whether every deletion fails, while reading and writing work.
    pub fn refuse_deletions(&self, is_refusing: bool) {
        self.memory().keeps_everything = is_refusing;
    }

    /// Returns whether the planned fault has happened.
    pub fn heal(&self) -> bool {
        let mut memory = self.memory();
        memory.blocked = None;
        memory
            .fault
            .take()
            .is_none_or(|(call, _)| memory.calls > call)
    }

    pub fn names(&self) -> Vec<String> {
        self.memory()
            .items
            .keys()
            .map(|name| name.as_str().to_owned())
            .collect()
    }

    /// Changes the stored bytes behind the back of the vault. Panics when no name ends like this.
    pub fn damage(&self, name_end: &str, change: impl FnOnce(&mut Vec<u8>)) {
        let mut memory = self.memory();
        let item = memory
            .items
            .iter_mut()
            .find(|(name, _)| name.as_str().ends_with(name_end));
        change(item.expect("the item exists").1);
    }

    pub fn remove(&self, name_end: &str) {
        self.memory()
            .items
            .retain(|name, _| !name.as_str().ends_with(name_end));
    }

    fn write(&self, work: impl FnOnce(&mut BTreeMap<ItemName, Vec<u8>>)) -> Result<(), StoreError> {
        let is_lost = matches!(*self.memory(), Memory { fault: Some((call, Fault::Lost)), calls, .. } if call == calls);
        self.call(|items| {
            if !is_lost {
                work(items)
            }
        })
    }

    fn call<T>(
        &self,
        work: impl FnOnce(&mut BTreeMap<ItemName, Vec<u8>>) -> T,
    ) -> Result<T, StoreError> {
        let mut memory = self.memory();
        if let Some(error) = memory.blocked {
            return Err(error);
        }
        let number = memory.calls;
        memory.calls += 1;
        match memory.fault {
            Some((call, fault)) if call == number => match fault {
                Fault::Fails(error) => Err(error),
                Fault::WorksButFails(error) => {
                    work(&mut memory.items);
                    Err(error)
                }
                Fault::Lost => Ok(work(&mut memory.items)),
                Fault::StopsBefore | Fault::StopsAfter => {
                    if fault == Fault::StopsAfter {
                        work(&mut memory.items);
                    }
                    memory.blocked = Some(StoreError::Unavailable);
                    Err(StoreError::Unavailable)
                }
            },
            _ => Ok(work(&mut memory.items)),
        }
    }
}

impl SecretItems for MemoryStore {
    fn probe(&self) -> Result<(), StoreError> {
        self.call(|_| ())
    }

    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError> {
        self.write(|items| {
            items.insert(name.clone(), value.expose().to_vec());
        })
    }

    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError> {
        self.call(|items| items.get(name).cloned().map(Secret::new))
    }

    fn delete(&self, name: &ItemName) -> Result<(), StoreError> {
        if self.memory().keeps_everything {
            return Err(StoreError::Unavailable);
        }
        self.write(|items| {
            items.remove(name);
        })
    }
}

/// Checks an adapter against a working, unlocked store. `open` opens the same store again, as after a restart. Leaves two
/// profiles behind that have a manifest and no credentials. Panics on the first difference.
pub fn check_adapter<S: SecretItems>(open: impl Fn() -> S) {
    let (one, other) = (ItemName::for_check("one"), ItemName::for_check("other"));
    let store = open();
    store.probe().expect("the store is ready");
    store
        .delete(&one)
        .expect("deleting what is not there succeeds");
    store
        .delete(&other)
        .expect("deleting what is not there succeeds");
    assert!(
        store.get(&one).expect("reads").is_none(),
        "a missing value is None, not an error"
    );

    let every_byte: Vec<u8> = (0..=255).cycle().take(MAX_ITEM_BYTES).collect();
    store
        .put(&one, &Secret::new(every_byte.clone()))
        .expect("writes the largest value");
    store.put(&other, &text("other")).expect("writes");
    let read = |name: &ItemName| {
        open()
            .get(name)
            .expect("reads")
            .map(|value| value.expose().to_vec())
    };
    assert_eq!(
        read(&one).as_ref(),
        Some(&every_byte),
        "every byte survives a restart"
    );
    store.put(&one, &text("short")).expect("replaces");
    assert_eq!(
        read(&one).as_deref(),
        Some(&b"short"[..]),
        "a replaced value leaves nothing of the old one"
    );
    store.delete(&one).expect("deletes");
    assert_eq!(read(&one), None);
    assert_eq!(
        read(&other).as_deref(),
        Some(&b"other"[..]),
        "names do not affect each other"
    );
    store.delete(&other).expect("deletes");

    let scope = |profile| ProfileScope::new("adapter-check", profile).expect("a valid id");
    let vault = |profile| Vault::new(open(), scope(profile));
    let (first, second) = (Marker::new(1), Marker::new(2));
    let import = |profile, marker: &Marker| {
        let generation = vault(profile).stage(&marker.secrets()).expect("stages");
        vault(profile)
            .commit(generation, address('a'))
            .expect("commits");
        generation
    };
    let has = |profile, generation, marker: &Marker| {
        vault(profile).with_buyer_secrets(generation, |secrets| marker.is_same(secrets))
    };
    import("first", &first);
    let kept = import("second", &second);
    let replaced = import("first", &second);
    assert_eq!(
        has("first", replaced, &second),
        Ok(true),
        "a new import replaces the old one"
    );
    vault("first").erase().expect("erases");
    assert_eq!(
        has("first", replaced, &second),
        Err(VaultError::NotConfigured)
    );
    assert_eq!(
        has("second", kept, &second),
        Ok(true),
        "another profile is untouched"
    );
    vault("second").erase().expect("erases");
}

/// Checks an adapter whose store is locked, or closed to this application. Every call has to say so.
pub fn check_blocked_adapter(store: &impl SecretItems, expected: StoreError) {
    let name = ItemName::for_check("blocked");
    assert_eq!(store.probe(), Err(expected));
    assert_eq!(store.put(&name, &text("value")), Err(expected));
    assert_eq!(
        store.get(&name).map(|value| value.is_some()),
        Err(expected),
        "never None and never an old value"
    );
    assert_eq!(store.delete(&name), Err(expected));
}
