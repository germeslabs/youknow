//! Runs against the real Keychain Services with made-up credentials.
//!
//! A test program has no Apple team, so the full set of checks uses a keychain file in a temporary folder. The keychain
//! of a release has to refuse this program, and that is checked too.
#![cfg(target_os = "macos")]

mod support;

use std::path::{Path, PathBuf};

use support::{child, folder_for_child, run, signed_copy};
use tempfile::TempDir;
use youknow_wallet_import::store::{ProfileScope, SecretItems, StoreError};
use youknow_wallet_import::testing::{Marker, address, check_adapter, check_blocked_adapter};
use youknow_wallet_import::vault::{Vault, VaultError};
use youknow_wallet_store_macos::keychain::{AccessGroup, Keychain};

const PASSWORD: &str = "a made-up password";

/// A keychain of this test alone. The keychains of the user are not touched.
struct KeychainFile(TempDir);

impl KeychainFile {
    fn new() -> Self {
        let file = Self(TempDir::new().unwrap());
        file.security(&["create-keychain", "-p", PASSWORD]);
        // No lock after a pause or a sleep: only the test locks it.
        file.security(&["set-keychain-settings"]);
        file.unlock();
        file
    }

    fn folder(&self) -> &Path {
        self.0.path()
    }

    fn open(&self) -> Keychain {
        Keychain::file(&path_in(self.folder())).unwrap()
    }

    fn vault(&self) -> Vault<Keychain> {
        vault(self.open())
    }

    fn lock(&self) {
        self.security(&["lock-keychain"]);
    }

    fn unlock(&self) {
        self.security(&["unlock-keychain", "-p", PASSWORD]);
    }

    fn security(&self, command: &[&str]) {
        let path = path_in(self.folder());
        run("security", &[command, &[path.to_str().unwrap()]].concat());
    }
}

impl Drop for KeychainFile {
    fn drop(&mut self) {
        // Also takes it out of the search list. The folder is deleted after this.
        let _ = std::process::Command::new("security")
            .arg("delete-keychain")
            .arg(path_in(self.folder()))
            .output();
    }
}

fn path_in(folder: &Path) -> PathBuf {
    folder.join("test.keychain-db")
}

fn vault(keychain: Keychain) -> Vault<Keychain> {
    Vault::new(
        keychain,
        ProfileScope::new("installation", "profile").unwrap(),
    )
}

fn import(keychain: &KeychainFile, marker: &Marker) -> u64 {
    let generation = keychain.vault().stage(&marker.secrets()).unwrap();
    keychain.vault().commit(generation, address('a')).unwrap();
    generation
}

fn has(vault: &Vault<Keychain>, generation: u64, marker: &Marker) -> Result<bool, VaultError> {
    vault.with_buyer_secrets(generation, |secrets| marker.is_same(secrets))
}

#[test]
fn passes_the_checks_of_every_store() {
    let keychain = KeychainFile::new();
    check_adapter(|| keychain.open());
}

#[test]
fn a_locked_keychain_says_so_before_and_after_its_first_use() {
    let keychain = KeychainFile::new();
    keychain.lock();
    check_blocked_adapter(&keychain.open(), StoreError::Locked);
    keychain.unlock();
    keychain.open().probe().unwrap();
    keychain.lock();
    check_blocked_adapter(&keychain.open(), StoreError::Locked);
}

#[test]
fn a_lock_after_the_consent_window_opened_stops_the_signature() {
    let keychain = KeychainFile::new();
    let marker = Marker::new(1);
    let generation = import(&keychain, &marker);
    // The same open vault: nothing it has read before may answer.
    let mut opened = keychain.vault();
    assert_eq!(has(&opened, generation, &marker), Ok(true));
    keychain.lock();
    assert_eq!(
        has(&opened, generation, &marker),
        Err(VaultError::WalletLocked)
    );
    assert_eq!(opened.reopen().unwrap_err(), VaultError::WalletLocked);
    keychain.unlock();
    assert_eq!(has(&opened, generation, &marker), Ok(true));
}

#[test]
fn a_keychain_that_is_gone_is_never_an_empty_one() {
    let keychain = KeychainFile::new();
    let opened = keychain.open();
    opened.probe().unwrap();
    std::fs::remove_file(path_in(keychain.folder())).unwrap();
    check_blocked_adapter(&opened, StoreError::Unavailable);
    assert!(!path_in(keychain.folder()).exists());
}

#[test]
fn another_process_of_the_same_program_reads_the_set_and_a_changed_one_does_not() {
    let keychain = KeychainFile::new();
    let marker = Marker::new(1);
    assert_eq!(import(&keychain, &marker), 1);

    let same = std::env::current_exe().unwrap();
    let output = child(&same, "child_reads_the_set", keychain.folder());
    assert!(output.status.success(), "{output:?}");

    let changed = signed_copy(keychain.folder(), "changed-program", &[]);
    let output = child(&changed, "child_is_refused", keychain.folder());
    assert!(output.status.success(), "{output:?}");
}

#[test]
#[ignore = "started by another test"]
fn child_reads_the_set() {
    let Some(folder) = folder_for_child() else {
        return;
    };
    let vault = vault(Keychain::file(&path_in(&folder)).unwrap());
    assert_eq!(has(&vault, 1, &Marker::new(1)), Ok(true));
}

#[test]
#[ignore = "started by another test"]
fn child_is_refused() {
    let Some(folder) = folder_for_child() else {
        return;
    };
    let vault = vault(Keychain::file(&path_in(&folder)).unwrap());
    let result = has(&vault, 1, &Marker::new(1));
    assert!(
        matches!(
            result,
            Err(VaultError::StorageUnavailable | VaultError::WalletLocked)
        ),
        "{result:?}"
    );
}

fn release_keychain() -> Keychain {
    Keychain::data_protection(AccessGroup::new("ABCDE12345", "markets.youknow.wallet").unwrap())
}

#[test]
fn the_release_keychain_refuses_a_program_without_the_entitlement() {
    check_blocked_adapter(&release_keychain(), StoreError::Denied);
}

#[test]
fn a_program_that_only_claims_the_entitlement_gets_nothing() {
    let folder = TempDir::new().unwrap();
    let entitlements = folder.path().join("claimed.plist");
    std::fs::write(
        &entitlements,
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>keychain-access-groups</key>
<array><string>ABCDE12345.markets.youknow.wallet</string></array></dict></plist>"#,
    )
    .unwrap();
    let claiming = signed_copy(
        folder.path(),
        "claiming-program",
        &["--entitlements", entitlements.to_str().unwrap()],
    );
    let output = child(&claiming, "child_uses_the_release_keychain", folder.path());
    // macOS does not even start such a program, so its test cannot succeed.
    assert!(!output.status.success(), "{output:?}");
}

#[test]
#[ignore = "started by another test"]
fn child_uses_the_release_keychain() {
    if folder_for_child().is_some() {
        release_keychain().probe().unwrap();
    }
}
