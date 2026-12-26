//! An import is complete or it did not happen, whatever goes wrong and whenever.

use std::sync::OnceLock;

use youknow_wallet_import::BuyerSecrets;
use youknow_wallet_import::store::{ProfileScope, StoreError};
use youknow_wallet_import::testing::{
    Fault, Marker, MemoryStore, address, check_adapter, check_blocked_adapter,
};
use youknow_wallet_import::vault::{Active, Address, Status, Vault, VaultError};

const ERRORS: [(StoreError, VaultError); 3] = [
    (StoreError::Locked, VaultError::WalletLocked),
    (StoreError::Denied, VaultError::StorageUnavailable),
    (StoreError::Unavailable, VaultError::StorageUnavailable),
];

const FAULTS: [Fault; 6] = [
    Fault::Fails(StoreError::Locked),
    Fault::Fails(StoreError::Unavailable),
    Fault::WorksButFails(StoreError::Unavailable),
    Fault::Lost,
    Fault::StopsBefore,
    Fault::StopsAfter,
];

/// Making a set takes much longer than storing it, and the tests need the same few sets hundreds of times.
fn marker(seed: u8) -> &'static (Marker, BuyerSecrets) {
    static MARKERS: [OnceLock<(Marker, BuyerSecrets)>; 4] = [const { OnceLock::new() }; 4];
    MARKERS[usize::from(seed)].get_or_init(|| {
        let marker = Marker::new(seed);
        let secrets = marker.secrets();
        (marker, secrets)
    })
}

fn vault(store: &MemoryStore) -> Vault<MemoryStore> {
    Vault::new(
        store.clone(),
        ProfileScope::new("installation", "profile").unwrap(),
    )
}

fn import(store: &MemoryStore, seed: u8, address: Address) -> u64 {
    let generation = vault(store).stage(&marker(seed).1).unwrap();
    vault(store).commit(generation, address).unwrap();
    generation
}

fn has(store: &MemoryStore, generation: u64, seed: u8) -> Result<bool, VaultError> {
    vault(store).with_buyer_secrets(generation, |secrets| marker(seed).0.is_same(secrets))
}

/// The three parts of each named generation, the manifest and its copy, nothing else.
fn assert_only(store: &MemoryStore, generations: &[u64], context: &str) {
    let names = store.names();
    assert_eq!(
        names.len(),
        generations.len() * 3 + 2,
        "{context}: {names:?}"
    );
    for generation in generations {
        let parts = names
            .iter()
            .filter(|name| name.contains(&format!("/{generation}/")))
            .count();
        assert_eq!(parts, 3, "{context}: {names:?}");
    }
}

/// Runs `action` once for every kind of fault at every call of the store, and `check` after the store works again.
fn at_every_call<T>(
    prepare: impl Fn() -> MemoryStore,
    action: impl Fn(&MemoryStore) -> T,
    check: impl Fn(&MemoryStore, T, &str),
) {
    for fault in FAULTS {
        for call in 0.. {
            assert!(call < 200, "the action never ends");
            let store = prepare();
            store.fail_at(call, fault);
            let result = action(&store);
            if !store.heal() {
                assert!(call > 3, "the action used the store");
                break;
            }
            check(&store, result, &format!("{fault:?} at call {call}"));
        }
    }
}

#[test]
fn a_set_is_staged_then_active_and_survives_a_restart() {
    let store = MemoryStore::default();
    assert_eq!(vault(&store).reopen(), Ok(Status::default()));
    assert_eq!(has(&store, 1, 1), Err(VaultError::NotConfigured));

    let generation = vault(&store).stage(&marker(1).1).unwrap();
    let staged = Status {
        staged: Some(generation),
        ..Status::default()
    };
    assert_eq!(vault(&store).reopen(), Ok(staged));
    // The owner chooses an address with the API key. Nothing can be signed yet.
    let key_id =
        |generation| vault(&store).with_api_key(generation, |key| key.key_id.expose().to_vec());
    assert_eq!(key_id(generation), Ok(Marker::new(1).key_id.into_bytes()));
    assert_eq!(has(&store, generation, 1), Err(VaultError::OtherGeneration));
    assert_eq!(key_id(generation + 1), Err(VaultError::OtherGeneration));
    assert_eq!(
        vault(&store).commit(generation + 1, address('a')),
        Err(VaultError::OtherGeneration)
    );

    let active = Status {
        active: Some(Active {
            generation,
            address: address('a'),
        }),
        ..Status::default()
    };
    assert_eq!(
        vault(&store).commit(generation, address('a')),
        Ok(active.clone())
    );
    assert_eq!(
        vault(&store).commit(generation, address('a')),
        Ok(active.clone()),
        "a repeat changes nothing"
    );
    assert_eq!(
        vault(&store).commit(generation, address('b')),
        Err(VaultError::OtherGeneration)
    );
    assert_eq!(vault(&store).reopen(), Ok(active));
    assert_eq!(has(&store, generation, 1), Ok(true));
}

#[test]
fn a_new_import_replaces_the_old_one_only_when_it_is_confirmed() {
    let store = MemoryStore::default();
    let old = import(&store, 1, address('a'));
    let cancelled = vault(&store).stage(&marker(2).1).unwrap();
    assert_eq!(has(&store, old, 1), Ok(true));
    vault(&store).discard_staged().unwrap();
    assert_only(&store, &[old], "cancelled");

    let dropped = vault(&store).stage(&marker(2).1).unwrap();
    let new = vault(&store).stage(&marker(3).1).unwrap();
    assert!(
        cancelled < dropped && dropped < new,
        "a generation is never used twice"
    );
    assert_only(&store, &[old, new], "staged twice");
    vault(&store).commit(new, address('b')).unwrap();
    assert_only(&store, &[new], "replaced");
    assert_eq!(has(&store, old, 1), Err(VaultError::OtherGeneration));
    assert_eq!(has(&store, new, 3), Ok(true));
}

#[test]
fn an_interrupted_stage_keeps_the_old_set_and_leaves_nothing() {
    let prepare = || {
        let store = MemoryStore::default();
        import(&store, 1, address('a'));
        store
    };
    at_every_call(
        prepare,
        |store| vault(store).stage(&marker(2).1),
        |store, result, context| {
            let status = vault(store).reopen().expect(context);
            assert_eq!(
                status.active,
                Some(Active {
                    generation: 1,
                    address: address('a')
                }),
                "{context}"
            );
            assert_eq!(has(store, 1, 1), Ok(true), "{context}");
            if let Ok(generation) = result {
                assert_eq!(status.staged, Some(generation), "{context}");
            }
            // A set whose last step was unclear is either complete or gone.
            match status.staged {
                Some(generation) => {
                    assert_only(store, &[1, generation], context);
                    vault(store)
                        .commit(generation, address('b'))
                        .expect(context);
                    assert_eq!(has(store, generation, 2), Ok(true), "{context}");
                }
                None => assert_only(store, &[1], context),
            }
        },
    );
}

#[test]
fn an_interrupted_commit_leaves_one_complete_set() {
    let prepare = || {
        let store = MemoryStore::default();
        import(&store, 1, address('a'));
        vault(&store).stage(&marker(2).1).unwrap();
        store
    };
    at_every_call(
        prepare,
        |store| vault(store).commit(2, address('b')),
        |store, result, context| {
            let status = vault(store).reopen().expect(context);
            let active = status.active.expect(context);
            if result.is_ok() {
                assert_eq!(active.generation, 2, "{context}");
            }
            if active.generation == 2 {
                assert_eq!(active.address, address('b'), "{context}");
                assert_eq!(
                    (has(store, 2, 2), has(store, 1, 1)),
                    (Ok(true), Err(VaultError::OtherGeneration)),
                    "{context}"
                );
                assert_only(store, &[2], context);
            } else {
                assert_eq!(
                    (active.generation, active.address),
                    (1, address('a')),
                    "{context}"
                );
                assert_eq!(
                    (has(store, 1, 1), status.staged),
                    (Ok(true), Some(2)),
                    "{context}"
                );
                assert_only(store, &[1, 2], context);
            }
        },
    );
}

#[test]
fn an_interrupted_erase_is_finished_later_and_never_reports_success_early() {
    let prepare = || {
        let store = MemoryStore::default();
        import(&store, 1, address('a'));
        vault(&store).stage(&marker(2).1).unwrap();
        store
    };
    at_every_call(
        prepare,
        |store| vault(store).erase(),
        |store, result, context| {
            match result {
                Ok(()) => assert_only(store, &[], context),
                // The first write did not happen, or the profile is off.
                Err(_) => assert!(
                    matches!(
                        has(store, 1, 1),
                        Ok(true) | Err(VaultError::DeletePending | VaultError::NotConfigured)
                    ),
                    "{context}"
                ),
            }
            vault(store).erase().expect(context);
            assert_only(store, &[], context);
            assert_eq!(vault(store).reopen(), Ok(Status::default()), "{context}");
            assert_eq!(
                import(store, 3, address('c')),
                3,
                "{context}: an old approval must not fit"
            );
        },
    );
}

#[test]
fn a_pending_deletion_blocks_the_profile_and_survives_a_restart() {
    let store = MemoryStore::default();
    import(&store, 1, address('a'));
    // Calls: read the manifest, twice write and read the copy and the manifest, then the first deletion.
    store.fail_at(9, Fault::StopsBefore);
    assert_eq!(vault(&store).erase(), Err(VaultError::DeletePending));
    assert!(store.heal());
    assert_eq!(has(&store, 1, 1), Err(VaultError::DeletePending));
    assert_eq!(
        vault(&store).stage(&marker(2).1),
        Err(VaultError::DeletePending)
    );
    assert_eq!(
        vault(&store).reopen(),
        Ok(Status::default()),
        "a restart finishes the deletion"
    );
    assert_only(&store, &[], "erased");
}

#[test]
fn a_set_that_cannot_be_deleted_is_not_forgotten() {
    type Prepare = fn(&MemoryStore) -> u64;
    let staged: Prepare = |store| vault(store).stage(&marker(1).1).unwrap();
    let active: Prepare = |store| import(store, 1, address('a'));
    for prepare in [staged, active] {
        let store = MemoryStore::default();
        let generation = prepare(&store);
        store.refuse_deletions(true);
        for _ in 0..2 {
            assert_eq!(
                vault(&store).erase_generation(generation),
                Err(VaultError::DeletePending)
            );
            // Also after a restart.
            assert_eq!(vault(&store).reopen(), Err(VaultError::DeletePending));
        }
        store.refuse_deletions(false);
        // The service no longer knows the number and names the first one.
        vault(&store).erase_generation(1).unwrap();
        assert_eq!(vault(&store).reopen(), Ok(Status::default()));
        assert_only(&store, &[], "deleted");
    }
}

#[test]
fn a_failed_first_import_that_cannot_be_deleted_is_not_forgotten() {
    let store = MemoryStore::default();
    store.refuse_deletions(true);
    // Calls: probe, read both manifests, twice write and read them, then the first part.
    store.fail_at(8, Fault::Fails(StoreError::Unavailable));
    assert_eq!(
        vault(&store).stage(&marker(1).1),
        Err(VaultError::StorageUnavailable)
    );
    assert!(store.heal());
    assert_eq!(vault(&store).reopen(), Err(VaultError::DeletePending));
    store.refuse_deletions(false);
    assert_eq!(vault(&store).reopen(), Ok(Status::default()));
    assert_only(&store, &[], "deleted");
}

#[test]
fn a_closed_store_stops_everything_without_a_fallback() {
    for (closed, expected) in ERRORS {
        let store = MemoryStore::default();
        let generation = import(&store, 1, address('a'));
        let staged = vault(&store).stage(&marker(2).1).unwrap();
        let mut open_vault = vault(&store);
        assert_eq!(
            open_vault.with_buyer_secrets(generation, |_| ()),
            Ok(()),
            "approved while open"
        );
        store.block(closed);
        check_blocked_adapter(&store, closed);

        // The lock came between the approval and the signature: no value from memory is used.
        let never = |_: &BuyerSecrets| panic!("no credential without the store");
        assert_eq!(
            open_vault.with_buyer_secrets(generation, never),
            Err(expected)
        );
        assert_eq!(
            open_vault.with_api_key(generation, |_| panic!("no credential without the store")),
            Err::<(), _>(expected)
        );
        assert_eq!(open_vault.reopen(), Err(expected));
        assert_eq!(open_vault.stage(&marker(3).1), Err(expected));
        assert_eq!(open_vault.commit(staged, address('b')), Err(expected));
        assert_eq!(open_vault.erase(), Err(expected));

        store.heal();
        assert_eq!(has(&store, generation, 1), Ok(true));
    }
}

fn damage_all(store: &MemoryStore) {
    for part in ["key-id", "key-secret", "wallet-secret"] {
        store.damage(&format!("/2/{part}"), Vec::clear);
    }
}

#[test]
fn a_missing_or_damaged_part_blocks_the_profile_until_a_new_import() {
    for part in ["key-id", "key-secret", "wallet-secret"] {
        let name = format!("/1/{part}");
        let damages: [&dyn Fn(&MemoryStore); 4] = [
            &|store| store.remove(&name),
            &|store| store.damage(&name, |bytes| *bytes.last_mut().unwrap() ^= 1),
            &|store| store.damage(&name, |bytes| bytes.truncate(10)),
            &|store| store.damage(&name, Vec::clear),
        ];
        for damage in damages {
            let store = MemoryStore::default();
            import(&store, 1, address('a'));
            damage(&store);
            let status = vault(&store).reopen().unwrap();
            assert!(status.is_damaged, "{part}");
            let active = Active {
                generation: 1,
                address: address('a'),
            };
            assert_eq!(status.active, Some(active));
            // A store that does not work says nothing about the set.
            for call in 0..6 {
                store.fail_at(call, Fault::Fails(StoreError::Unavailable));
                assert_eq!(
                    vault(&store).reopen(),
                    Err(VaultError::StorageUnavailable),
                    "{part} {call}"
                );
                store.heal();
            }
            assert_eq!(
                has(&store, 1, 1),
                Err(VaultError::StorageUnavailable),
                "{part}"
            );
            assert_eq!(import(&store, 2, address('b')), 2);
            assert_eq!(has(&store, 2, 2), Ok(true));
            assert_only(&store, &[2], part);
            assert!(!vault(&store).reopen().unwrap().is_damaged);

            damage_all(&store);
            assert!(vault(&store).reopen().unwrap().is_damaged);
            vault(&store).erase_generation(2).unwrap();
            assert_eq!(vault(&store).reopen(), Ok(Status::default()));
        }
    }
}

#[test]
fn a_damaged_staged_set_is_not_committed() {
    let store = MemoryStore::default();
    let old = import(&store, 1, address('a'));
    let staged = vault(&store).stage(&marker(2).1).unwrap();
    store.remove(&format!("/{staged}/wallet-secret"));
    assert_eq!(
        vault(&store).commit(staged, address('b')),
        Err(VaultError::StorageUnavailable)
    );
    assert_eq!(has(&store, old, 1), Ok(true));
}

#[test]
fn a_lost_or_damaged_manifest_is_restored_from_the_other_one() {
    for name in ["/manifest", "/manifest-copy"] {
        let damages: [&dyn Fn(&MemoryStore); 2] = [&|store| store.remove(name), &|store| {
            store.damage(name, |bytes| bytes.push(b'1'))
        }];
        for damage in damages {
            let store = MemoryStore::default();
            import(&store, 1, address('a'));
            let staged = vault(&store).stage(&marker(2).1).unwrap();
            let before = vault(&store).reopen().unwrap();

            damage(&store);
            assert_eq!(has(&store, 1, 1), Ok(true), "{name}");
            assert_eq!(vault(&store).reopen(), Ok(before), "{name}");
            // Both are there again: the other one can go now.
            let other = if name == "/manifest" {
                "/manifest-copy"
            } else {
                "/manifest"
            };
            store.damage(other, Vec::clear);
            vault(&store).commit(staged, address('b')).unwrap();
            assert_eq!(has(&store, 2, 2), Ok(true), "{name}");
            assert_only(&store, &[2], name);

            damage(&store);
            vault(&store).erase().unwrap();
            assert_only(&store, &[], name);
            // An old approval never fits a later import.
            damage(&store);
            assert_eq!(import(&store, 1, address('a')), 3, "{name}");
        }
    }
}

#[test]
fn a_manifest_lost_after_an_interruption_does_not_lose_a_credential() {
    let prepare = || {
        let store = MemoryStore::default();
        import(&store, 1, address('a'));
        store
    };
    let import_again = |store: &MemoryStore| {
        let generation = vault(store).stage(&marker(2).1)?;
        vault(store).commit(generation, address('b'))
    };
    at_every_call(prepare, import_again, |store, _, context| {
        store.damage("/manifest", Vec::clear);
        let status = vault(store).reopen().unwrap();
        assert!(!status.is_damaged, "{context}");
        let generation = status.active.unwrap().generation;
        let seed = if generation == 1 { 1 } else { 2 };
        assert_eq!(has(store, generation, seed), Ok(true), "{context}");
        vault(store).erase().unwrap();
        assert_only(store, &[], context);
    });
}

#[test]
fn two_damaged_manifests_are_reported_and_not_replaced() {
    let store = MemoryStore::default();
    import(&store, 1, address('a'));
    store.damage("/manifest", |bytes| bytes.push(b'1'));
    store.damage("/manifest-copy", |bytes| bytes.push(b'1'));
    assert_eq!(vault(&store).reopen(), Err(VaultError::StorageUnavailable));
    assert_eq!(
        vault(&store).stage(&marker(2).1),
        Err(VaultError::StorageUnavailable)
    );
    assert_eq!(vault(&store).erase(), Err(VaultError::StorageUnavailable));
    assert_only(&store, &[1], "nothing is lost");
}

#[test]
fn installations_and_profiles_are_separate() {
    let store = MemoryStore::default();
    import(&store, 1, address('a'));
    for (installation, profile) in [("installation", "profile-2"), ("installation-2", "profile")] {
        let mut other = Vault::new(
            store.clone(),
            ProfileScope::new(installation, profile).unwrap(),
        );
        assert_eq!(other.reopen(), Ok(Status::default()));
        other.stage(&marker(2).1).unwrap();
        other.erase().unwrap();
    }
    assert_eq!(has(&store, 1, 1), Ok(true));
    for id in ["", "a/b", "A", "..", &"a".repeat(65)] {
        assert!(
            ProfileScope::new(id, "profile").is_err()
                && ProfileScope::new("installation", id).is_err(),
            "{id}"
        );
    }
}

#[test]
fn erasing_one_generation_leaves_the_others() {
    let store = MemoryStore::default();
    let first = vault(&store).stage(&marker(1).1).unwrap();
    vault(&store).commit(first, address('a')).unwrap();
    let second = vault(&store).stage(&marker(2).1).unwrap();

    vault(&store).erase_generation(second).unwrap();
    assert_eq!(has(&store, first, 1), Ok(true));
    assert_eq!(vault(&store).reopen().unwrap().staged, None);
    // Gone already, or never there.
    vault(&store).erase_generation(second).unwrap();
    vault(&store).erase_generation(9).unwrap();
    assert_eq!(has(&store, first, 1), Ok(true));

    let third = vault(&store).stage(&marker(2).1).unwrap();
    store.block(StoreError::Locked);
    assert!(vault(&store).erase_generation(first).is_err());
    store.heal();
    vault(&store).erase_generation(first).unwrap();
    vault(&store).erase_generation(third).unwrap();
    assert_eq!(vault(&store).reopen(), Ok(Status::default()));
    assert_eq!(store.names().len(), 2, "only the manifest and its copy");
}

#[test]
fn nothing_that_can_be_shown_contains_a_credential() {
    let marker = Marker::new(1);
    let secrets = marker.secrets();
    let store = MemoryStore::default();
    let staged = vault(&store).stage(&secrets).unwrap();
    let mut shown = format!(
        "{secrets:?} {:?} {:?}",
        secrets.api_key(),
        marker.key_file()
    );
    shown += &format!("{:?}", vault(&store).commit(staged, address('a')).unwrap());
    shown += &format!("{:?}", store.names());
    for error in [VaultError::WalletLocked, VaultError::OtherGeneration] {
        shown += &format!("{error} {error:?}");
    }
    for value in [&marker.key_id, &marker.key_secret, &marker.wallet_secret] {
        assert!(!shown.contains(&value[..8]), "{shown}");
        assert!(
            !shown.contains(format!("{:?}", &value.as_bytes()[..4]).trim_end_matches(']')),
            "{shown}"
        );
    }
}

#[test]
fn the_store_in_memory_passes_the_checks_for_an_adapter() {
    let store = MemoryStore::default();
    check_adapter(|| store.clone());
    assert_eq!(
        store.names().len(),
        4,
        "two manifests and their copies remain"
    );
}
