//! Nobody touches the computer in CI, so no answer of macOS may count as an owner.
#![cfg(target_os = "macos")]

use std::time::{Duration, SystemTime};

use youknow_wallet_store_macos::presence::{Operation, OwnerCheck, PresenceError};

fn operation() -> Operation {
    Operation {
        request_id: "test".to_owned(),
        generation: 1,
        digest: [1; 32],
    }
}

fn in_seconds(seconds: u64) -> SystemTime {
    SystemTime::now() + Duration::from_secs(seconds)
}

#[test]
fn a_prompt_that_nobody_answers_ends_without_a_presence() {
    // A signed-in Mac would show the prompt to its user.
    if std::env::var_os("CI").is_none() {
        return;
    }
    let (check, _canceller) = OwnerCheck::new(operation());
    let answer = check.ask("run an automatic test", in_seconds(3));
    println!("nobody answers: {answer:?}");
    assert!(matches!(
        answer,
        Err(PresenceError::Expired | PresenceError::Unverified | PresenceError::Cancelled)
    ));

    let (check, canceller) = OwnerCheck::new(operation());
    let cancelled = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(1));
        canceller.cancel();
    });
    let answer = check.ask("run an automatic test", in_seconds(60));
    println!("cancelled: {answer:?}");
    assert!(matches!(
        answer,
        Err(PresenceError::Cancelled | PresenceError::Unverified)
    ));
    cancelled.join().unwrap();
}

/// `cargo test -p youknow-wallet-store-macos --test presence -- --ignored --nocapture by_hand`, then prove who you are.
#[test]
#[ignore = "needs a person"]
fn by_hand_the_owner_agrees() {
    let (check, _canceller) = OwnerCheck::new(operation());
    let presence = check
        .ask("test the wallet. Please agree", in_seconds(60))
        .unwrap();
    assert_eq!(presence.confirm(&operation()), Ok(()));
}

/// As above, and press Cancel.
#[test]
#[ignore = "needs a person"]
fn by_hand_the_owner_declines() {
    let (check, _canceller) = OwnerCheck::new(operation());
    let answer = check.ask("test the wallet. Please press Cancel", in_seconds(60));
    assert_eq!(answer.unwrap_err(), PresenceError::Declined);
}
