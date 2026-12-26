//! Needs `node` on the PATH, as the rest of the package does.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use youknow_wallet_coinbase::{Answer, Helper, Pending, Read, ReadError};
use youknow_wallet_import::store::ProfileScope;
use youknow_wallet_import::testing::{Marker, MemoryStore, address};
use youknow_wallet_import::vault::{Vault, VaultError};
use youknow_wallet_import::{ApiKeySecret, Secret};

fn node() -> PathBuf {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    std::env::split_paths(&std::env::var_os("PATH").unwrap())
        .map(|folder| folder.join(name))
        .find(|path| path.is_file())
        .expect("node is not on the PATH")
}

fn helper() -> Helper {
    let tests = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests");
    Helper {
        node: node(),
        script: tests.join("stand-in.mjs"),
        cli: tests,
        timeout: Duration::from_secs(20),
    }
}

fn ask(helper: &Helper, behavior: &str) -> Result<Pending, ReadError> {
    let key = ApiKeySecret {
        key_id: Secret::new(behavior.as_bytes().to_vec()),
        key_secret: Secret::new(b"MARKER-KEY-SECRET".to_vec()),
    };
    helper.ask(&key, &Read::Accounts)
}

static NEVER: AtomicBool = AtomicBool::new(false);

#[test]
fn the_key_is_neither_in_the_arguments_nor_in_the_environment() {
    let answer = ask(&helper(), "inspect").unwrap().wait(&NEVER).unwrap();
    let Answer::Accounts(accounts) = answer else {
        panic!("not a list");
    };
    assert_eq!(accounts[0].name.as_deref(), Some("clean"));
}

#[test]
fn a_broken_helper_is_unavailable() {
    for behavior in ["exit", "flood"] {
        let answer = ask(&helper(), behavior).unwrap().wait(&NEVER);
        assert_eq!(answer, Err(ReadError::Unavailable), "{behavior}");
    }
    let quick = Helper {
        timeout: Duration::from_millis(300),
        ..helper()
    };
    assert_eq!(
        ask(&quick, "hang").unwrap().wait(&NEVER),
        Err(ReadError::Unavailable)
    );
}

#[test]
fn a_cancelled_helper_is_gone_even_if_it_does_not_listen() {
    let is_cancelled = AtomicBool::new(false);
    thread::scope(|scope| {
        scope.spawn(|| {
            thread::sleep(Duration::from_millis(300));
            is_cancelled.store(true, Ordering::Release);
        });
        let started = Instant::now();
        let answer = ask(&helper(), "stubborn").unwrap().wait(&is_cancelled);
        assert_eq!(answer, Err(ReadError::Cancelled));
        assert!(started.elapsed() < Duration::from_secs(5));
    });
}

#[test]
fn starts_only_installed_files() {
    for wrong in [
        Helper {
            node: "node".into(),
            ..helper()
        },
        Helper {
            node: helper().cli.join("missing"),
            ..helper()
        },
    ] {
        assert_eq!(ask(&wrong, "inspect").unwrap_err(), ReadError::Unavailable);
    }
}

/// The way of an import: the owner chooses an address with the staged key, before the set is active.
#[test]
fn reads_with_the_key_of_the_vault_and_does_not_hold_the_vault() {
    let scope = ProfileScope::new("installation", "profile").unwrap();
    let mut vault = Vault::new(MemoryStore::default(), scope);
    let generation = vault.stage(&Marker::new(1).secrets()).unwrap();
    let helper = helper();
    let pending = vault
        .with_api_key(generation, |key| helper.ask(key, &Read::Accounts))
        .unwrap()
        .unwrap();
    // The answer is still on its way.
    vault.commit(generation, address('b')).unwrap();
    assert!(matches!(pending.wait(&NEVER), Ok(Answer::Accounts(_))));

    vault.erase().unwrap();
    let refused = vault.with_api_key(generation, |key| helper.ask(key, &Read::Accounts));
    assert_eq!(refused.err(), Some(VaultError::NotConfigured));
}
