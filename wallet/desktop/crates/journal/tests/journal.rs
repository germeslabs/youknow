mod support;

use std::time::Duration;

use rusqlite::Connection;
use support::*;
use youknow_wallet_journal::{
    CheckedOrder, Decision, Error, Journal, OpenOptions, ProfileKey, Resend, Reservation, State,
    StopReason, Upstream,
};

struct Fixture {
    folder: tempfile::TempDir,
}

impl Fixture {
    fn new() -> Self {
        Self {
            folder: tempfile::tempdir().unwrap(),
        }
    }
    fn path(&self) -> std::path::PathBuf {
        self.folder.path().join("journal.sqlite")
    }
    fn open(&self) -> Journal {
        open(&self.path())
    }
    fn raw(&self) -> Connection {
        Connection::open(self.path()).unwrap()
    }
}

fn state(journal: &mut Journal, id: &youknow_wallet_journal::OperationId) -> State {
    journal.status(&profile("buyer"), id, NOW).unwrap().state
}

fn try_reserve(journal: &mut Journal) -> Reservation {
    journal
        .reserve(&profile("buyer"), &entry(7), &address("b1"), NOW)
        .unwrap()
}

#[test]
fn a_purchase_goes_from_reservation_to_the_chain() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = submitted(&mut journal);
    journal
        .record_upstream(&id, &Upstream::Queued, NOW)
        .unwrap();
    journal
        .record_upstream(
            &id,
            &Upstream::Sent {
                tx_hash: Some(hash("aa")),
            },
            NOW,
        )
        .unwrap();
    // The worker queued it again after a revert.
    journal
        .record_upstream(&id, &Upstream::Queued, NOW)
        .unwrap();
    assert_eq!(state(&mut journal, &id), State::Sent);
    journal
        .record_upstream(
            &id,
            &Upstream::Done {
                tx_hash: Some(hash("aa")),
            },
            NOW,
        )
        .unwrap();
    assert_eq!(
        state(&mut journal, &id),
        State::PendingVerification,
        "the word of the market is no proof"
    );

    let request = journal.unresolved(NOW).unwrap().remove(0);
    journal.reconcile(&bought(request), NOW).unwrap();
    let status = journal.status(&profile("buyer"), &id, NOW).unwrap();
    assert_eq!((status.state, status.entry), (State::Verified, entry(7)));
    assert_eq!(
        (status.tx_hash, status.opens_at),
        (Some(hash("aa")), Some(START))
    );
    assert!(journal.unresolved(NOW).unwrap().is_empty());
    assert!(
        matches!(try_reserve(&mut journal), Reservation::Existing(_)),
        "bought already"
    );
}

#[test]
fn one_reservation_for_a_buyer_and_an_entry() {
    let fixture = Fixture::new();
    let (mut codex, mut claude) = (fixture.open(), fixture.open());
    let id = reserve(&mut codex);
    match try_reserve(&mut claude) {
        Reservation::Existing(status) => {
            assert_eq!((status.operation_id, status.state), (id, State::Reserved))
        }
        other => panic!("{other:?}"),
    }
    let other_profile = claude
        .reserve(&profile("other"), &entry(7), &address("b1"), NOW)
        .unwrap();
    assert_eq!(other_profile, Reservation::HeldByAnotherProfile);
    // Another buyer or another entry is another purchase.
    for (entry_id, buyer) in [(7, "b2"), (8, "b1")] {
        let result = claude
            .reserve(&profile("buyer"), &entry(entry_id), &address(buyer), NOW)
            .unwrap();
        assert!(matches!(result, Reservation::Created(_)));
    }
}

#[test]
fn only_the_owner_reads_an_operation() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = submitted(&mut journal);
    let error = journal.status(&profile("other"), &id, NOW).unwrap_err();
    assert_eq!(error.code(), "not_found");
    let other_installation = ProfileKey {
        installation_id: "install-2".into(),
        ..profile("buyer")
    };
    assert!(matches!(
        journal.status(&other_installation, &id, NOW),
        Err(Error::NotFound)
    ));
    let reconnected = ProfileKey {
        generation: 2,
        ..profile("buyer")
    };
    assert_eq!(
        journal.status(&reconnected, &id, NOW).unwrap().state,
        State::Submitted
    );
}

#[test]
fn nothing_is_submitted_out_of_order_or_twice() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = reserve(&mut journal);
    assert!(matches!(
        journal.begin_submission(&id, NOW),
        Err(Error::WrongState)
    ));
    assert!(matches!(
        journal.request_consent(&id, NOW),
        Err(Error::WrongState)
    ));
    journal.record_checked(&id, &order("11"), NOW).unwrap();
    assert!(matches!(
        journal.begin_submission(&id, NOW),
        Err(Error::WrongState)
    ));
    assert!(matches!(
        journal.record_checked(&id, &order("12"), NOW),
        Err(Error::WrongState)
    ));
    journal.request_consent(&id, NOW).unwrap();
    let mut other_process = fixture.open();
    assert!(matches!(
        other_process.begin_submission(&id, NOW),
        Err(Error::WrongState)
    ));
    let _permit = journal.begin_submission(&id, NOW).unwrap();
    assert!(matches!(
        journal.begin_submission(&id, NOW),
        Err(Error::WrongState)
    ));
    assert!(
        matches!(
            journal.stop(&id, StopReason::Declined, NOW),
            Err(Error::WrongState)
        ),
        "too late to cancel"
    );
}

#[test]
fn a_stopped_operation_frees_the_entry_and_the_nonce() {
    for (reason, expected) in [
        (StopReason::Declined, State::Cancelled),
        (StopReason::PolicyDenied, State::Refused),
    ] {
        let fixture = Fixture::new();
        let mut journal = fixture.open();
        let id = awaiting_consent(&mut journal);
        journal.stop(&id, reason, NOW).unwrap();
        assert_eq!(state(&mut journal, &id), expected);
        assert_ne!(submitted(&mut journal), id);
    }
}

#[test]
fn a_nonce_belongs_to_one_live_operation_of_a_buyer() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    submitted(&mut journal);
    let mut check = |entry_id, buyer: &str| {
        let Reservation::Created(id) = journal
            .reserve(&profile("buyer"), &entry(entry_id), &address(buyer), NOW)
            .unwrap()
        else {
            panic!("not created")
        };
        journal.record_checked(&id, &order("11"), NOW)
    };
    assert!(matches!(check(8, "b1"), Err(Error::NonceInUse)));
    assert!(check(7, "b2").is_ok());
}

#[test]
fn wrong_times_of_an_order_are_refused() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = reserve(&mut journal);
    let good = order("11");
    for wrong in [
        CheckedOrder {
            submit_before: VALID_BEFORE + 1,
            ..good.clone()
        },
        CheckedOrder {
            valid_before: START + 1,
            ..good.clone()
        },
        CheckedOrder {
            valid_after: VALID_BEFORE,
            ..good.clone()
        },
        CheckedOrder {
            price: 0,
            ..good.clone()
        },
    ] {
        assert!(
            matches!(
                journal.record_checked(&id, &wrong, NOW),
                Err(Error::InvalidValue(_))
            ),
            "{wrong:?}"
        );
    }
    journal.record_checked(&id, &good, NOW).unwrap();
}

#[test]
fn the_first_submission_has_an_earlier_deadline_than_the_authorization() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = awaiting_consent(&mut journal);
    assert!(matches!(
        journal.begin_submission(&id, SUBMIT_BEFORE + 1),
        Err(Error::SubmissionExpired)
    ));
    assert_eq!(state(&mut journal, &id), State::AwaitingConsent);
    let _permit = journal.begin_submission(&id, SUBMIT_BEFORE).unwrap();

    // Second 80: nobody answered, so a repeat could be the first delivery.
    assert!(matches!(
        journal.resend(&id, SUBMIT_BEFORE).unwrap(),
        Resend::Permitted(_)
    ));
    assert!(matches!(
        journal.resend(&id, NOW + 80).unwrap(),
        Resend::ReconcileOnly
    ));
    assert_eq!(state(&mut journal, &id), State::PendingVerification);
    // It can still be charged until second 95, so the entry stays taken.
    let mut evidence = expired_unused(journal.unresolved(NOW).unwrap().remove(0));
    evidence.block_time = VALID_BEFORE - 1;
    journal.reconcile(&evidence, NOW).unwrap();
    assert!(matches!(
        try_reserve(&mut journal),
        Reservation::Existing(_)
    ));
    evidence.block_time = VALID_BEFORE;
    journal.reconcile(&evidence, NOW).unwrap();
    assert!(matches!(try_reserve(&mut journal), Reservation::Created(_)));
}

#[test]
fn an_accepted_payment_can_be_polled_after_the_deadline() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = submitted(&mut journal);
    journal
        .record_upstream(&id, &Upstream::Queued, NOW)
        .unwrap();
    let Resend::Permitted(permit) = journal.resend(&id, NOW + 80).unwrap() else {
        panic!("refused")
    };
    assert_eq!(permit.nonce(), &hash("11"), "the original pair");
}

#[test]
fn a_failure_of_the_market_does_not_free_the_entry() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = submitted(&mut journal);
    journal
        .record_upstream(&id, &Upstream::Failed, NOW)
        .unwrap();
    assert_eq!(state(&mut journal, &id), State::PendingVerification);
    assert!(matches!(
        journal.resend(&id, NOW).unwrap(),
        Resend::ReconcileOnly
    ));
    assert!(matches!(
        try_reserve(&mut journal),
        Reservation::Existing(_)
    ));
    // A late answer changes nothing.
    journal
        .record_upstream(&id, &Upstream::Queued, NOW)
        .unwrap();
    assert_eq!(state(&mut journal, &id), State::PendingVerification);
}

#[test]
fn a_conflict_keeps_the_transaction_and_the_reservation() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = submitted(&mut journal);
    let request = journal.unresolved(NOW).unwrap().remove(0);
    let mut evidence = bought(request.clone());
    evidence.accounted = false;
    assert!(matches!(
        journal.reconcile(&evidence, NOW).unwrap(),
        Decision::Conflict { .. }
    ));
    let status = journal.status(&profile("buyer"), &id, NOW).unwrap();
    assert_eq!(
        (status.state, status.tx_hash),
        (State::Conflict, Some(hash("aa")))
    );
    assert!(matches!(
        try_reserve(&mut journal),
        Reservation::Existing(_)
    ));
    assert!(matches!(
        journal.reconcile(&expired_unused(request), NOW),
        Err(Error::WrongState)
    ));
}

#[test]
fn evidence_of_another_payment_is_refused() {
    let fixture = Fixture::new();
    let mut journal = fixture.open();
    let id = submitted(&mut journal);
    let mut evidence = expired_unused(journal.unresolved(NOW).unwrap().remove(0));
    evidence.request.nonce = hash("12");
    assert!(matches!(
        journal.reconcile(&evidence, NOW),
        Err(Error::EvidenceMismatch)
    ));
    assert_eq!(state(&mut journal, &id), State::Submitted);
}

#[test]
fn a_storage_failure_gives_no_permit() {
    let fixture = Fixture::new();
    let id = {
        let options = OpenOptions {
            create: true,
            busy_timeout: Duration::from_millis(50),
        };
        let mut journal = Journal::open(&fixture.path(), options, NOW).unwrap();
        let id = awaiting_consent(&mut journal);
        let blocker = fixture.raw();
        blocker.execute_batch("BEGIN EXCLUSIVE").unwrap();
        assert_eq!(
            journal.begin_submission(&id, NOW).unwrap_err().code(),
            "storage_unavailable"
        );
        assert!(
            journal
                .reserve(&profile("buyer"), &entry(9), &address("b1"), NOW)
                .is_err()
        );
        blocker.execute_batch("ROLLBACK").unwrap();
        // A write that fails halfway, as on a full disk.
        blocker
            .execute_batch(
                "CREATE TRIGGER full AFTER UPDATE ON operations BEGIN SELECT RAISE(FAIL, 'disk full'); END",
            )
            .unwrap();
        assert_eq!(
            journal.begin_submission(&id, NOW).unwrap_err().code(),
            "storage_unavailable"
        );
        assert_eq!(state(&mut journal, &id), State::AwaitingConsent);
        blocker.execute_batch("DROP TRIGGER full").unwrap();
        id
    };
    assert_eq!(
        state(&mut fixture.open(), &id),
        State::Cancelled,
        "nothing was sent before the restart"
    );
}

#[test]
fn a_missing_or_foreign_journal_is_never_replaced() {
    let fixture = Fixture::new();
    let existing = OpenOptions::default();
    assert!(matches!(
        Journal::open(&fixture.path(), existing, NOW),
        Err(Error::Missing)
    ));
    assert!(!fixture.path().exists());
    std::fs::write(fixture.path(), "").unwrap();
    assert!(
        matches!(
            Journal::open(&fixture.path(), existing, NOW),
            Err(Error::Missing)
        ),
        "an emptied file"
    );

    fixture
        .raw()
        .execute_batch("CREATE TABLE other (id)")
        .unwrap();
    let create = OpenOptions {
        create: true,
        ..existing
    };
    assert!(matches!(
        Journal::open(&fixture.path(), create, NOW),
        Err(Error::NotAJournal)
    ));

    std::fs::write(
        fixture.path(),
        "not a database, but long enough to be read as the header of one",
    )
    .unwrap();
    assert_eq!(
        Journal::open(&fixture.path(), create, NOW)
            .err()
            .unwrap()
            .code(),
        "storage_unavailable"
    );
}

#[test]
fn a_journal_of_a_newer_version_is_refused() {
    let fixture = Fixture::new();
    drop(fixture.open());
    fixture
        .raw()
        .pragma_update(None, "user_version", 2)
        .unwrap();
    let result = Journal::open(&fixture.path(), OpenOptions::default(), NOW);
    assert!(matches!(result, Err(Error::NewerSchema(2))));
}

#[test]
fn the_journal_has_no_place_for_a_secret() {
    let fixture = Fixture::new();
    submitted(&mut fixture.open());
    let raw = fixture.raw();
    let mut statement = raw
        .prepare("SELECT name FROM pragma_table_info('operations')")
        .unwrap();
    let columns: Vec<String> = statement
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    // A new column needs a look at this list: no signature, credential, forecast or raw request.
    let public = "id installation_id profile_id generation session chain_id market buyer entry_id state reason \
                  order_id token nonce price valid_after valid_before submit_before opens_at tx_hash created_at \
                  updated_at";
    assert_eq!(columns, public.split_whitespace().collect::<Vec<_>>());
}

#[cfg(unix)]
#[test]
fn only_the_user_can_read_the_file() {
    use std::os::unix::fs::PermissionsExt;
    let fixture = Fixture::new();
    drop(fixture.open());
    let mode = std::fs::metadata(fixture.path())
        .unwrap()
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o600);
}
