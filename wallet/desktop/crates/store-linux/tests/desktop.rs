//! For a person at a real desktop, with a test account: see "Check on a real desktop" in
//! `docs/specs/wallet/w08-linux.md`. Writes made-up credentials into the keyring of this account and removes them.
#![cfg(target_os = "linux")]

use std::time::Duration;

use youknow_wallet_import::store::{ProfileScope, SecretItems};
use youknow_wallet_import::testing::{Marker, address};
use youknow_wallet_import::vault::Vault;
use youknow_wallet_store_linux::{Host, SecretServiceStore};

#[test]
#[ignore = "changes the keyring of the person who runs it"]
fn a_marker_survives() {
    let vault = |profile| {
        let scope = ProfileScope::new("desktop-check", profile).unwrap();
        Vault::new(SecretServiceStore::of_this_user(), scope)
    };
    SecretServiceStore::of_this_user().probe().unwrap();
    let marker = Marker::new(7);
    let import = |profile| {
        let generation = vault(profile).stage(&marker.secrets()).unwrap();
        vault(profile).commit(generation, address('a')).unwrap();
        generation
    };
    let (one, other) = (import("one"), import("other"));
    let read = |profile, generation| {
        vault(profile).with_buyer_secrets(generation, |secrets| marker.is_same(secrets))
    };
    assert_eq!(read("one", one), Ok(true));
    vault("one").erase().unwrap();
    assert!(read("one", one).is_err());
    assert_eq!(read("other", other), Ok(true), "the other profile stays");
    vault("other").erase().unwrap();
}

#[tokio::test]
#[ignore = "asks for the password of the person who runs it"]
async fn the_owner_confirms() {
    let host = Host::this_computer();
    host.check_session().await.unwrap();
    let limit = Duration::from_secs(60);
    let presence = host.verify_owner("desktop-check", 1, limit).await.unwrap();
    presence.use_for("desktop-check", 1).unwrap();
}
