//! Real processes: several at once, and one that dies at a chosen step.

mod support;

use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, Stdio};

use support::*;
use youknow_wallet_journal::{OperationId, Reservation, State, Upstream};

const PATH: &str = "JOURNAL_TEST_PATH";
const STEP: &str = "JOURNAL_TEST_STEP";

/// Not a test by itself: the other tests start this program again with only this function.
#[test]
fn child() {
    let (Ok(path), Ok(step)) = (std::env::var(PATH), std::env::var(STEP)) else {
        return;
    };
    let path = Path::new(&path);
    if step == "migration" {
        let raw = rusqlite::Connection::open(path).unwrap();
        // A small cache makes SQLite write pages before the commit, so that a rollback journal is left behind.
        raw.execute_batch("PRAGMA cache_size = 1; PRAGMA cache_spill = 1; BEGIN IMMEDIATE;")
            .unwrap();
        raw.execute_batch(include_str!("../src/schema_v1.sql"))
            .unwrap();
        raw.execute_batch(
            "CREATE TABLE filler AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
             SELECT randomblob(500) FROM n",
        )
        .unwrap();
        std::process::abort();
    }
    let mut journal = open(path);
    if step == "race" {
        let result = journal
            .reserve(&profile("buyer"), &entry(7), &address("b1"), NOW)
            .unwrap();
        println!(
            "\nresult {}",
            if matches!(result, Reservation::Created(_)) {
                "created"
            } else {
                "existing"
            }
        );
        // Stays alive until everybody has tried: the end of a process frees its reservation.
        std::io::stdin().read_line(&mut String::new()).unwrap();
        return;
    }
    let id = reserve(&mut journal);
    println!("\nresult {id}");
    let reached = |name: &str| {
        if step == name {
            std::process::abort();
        }
    };
    reached("reserved");
    journal.record_checked(&id, &order("11"), NOW).unwrap();
    reached("checked");
    journal.request_consent(&id, NOW).unwrap();
    reached("awaiting_consent");
    if step == "alive" {
        std::io::stdin().read_line(&mut String::new()).unwrap();
        std::process::abort();
    }
    let _permit = journal.begin_submission(&id, NOW).unwrap();
    // The process may have died before or after the signature left. The journal looks the same.
    reached("submitted");
    journal
        .record_upstream(&id, &Upstream::Queued, NOW)
        .unwrap();
    reached("queued");
    journal
        .record_upstream(
            &id,
            &Upstream::Sent {
                tx_hash: Some(hash("aa")),
            },
            NOW,
        )
        .unwrap();
    reached("sent");
    panic!("unknown step {step}");
}

fn start(path: &Path, step: &str) -> Child {
    Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "child", "--nocapture"])
        .env(PATH, path)
        .env(STEP, step)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap()
}

fn result(child: &mut Child) -> String {
    BufReader::new(child.stdout.as_mut().unwrap())
        .lines()
        .map(Result::unwrap)
        .find_map(|line| line.strip_prefix("result ").map(str::to_owned))
        .expect("the child printed no result")
}

#[test]
fn concurrent_processes_get_one_reservation() {
    let folder = tempfile::tempdir().unwrap();
    // The file does not exist yet, so they also race for the first migration.
    let path = folder.path().join("journal.sqlite");
    let mut children: Vec<Child> = (0..12).map(|_| start(&path, "race")).collect();
    let results: Vec<String> = children.iter_mut().map(result).collect();
    assert_eq!(
        results.iter().filter(|result| *result == "created").count(),
        1,
        "{results:?}"
    );
    for mut child in children {
        drop(child.stdin.take());
        assert!(child.wait().unwrap().success());
    }
}

#[test]
fn a_crash_before_submission_cancels_and_a_later_one_blocks() {
    for (step, expected) in [
        ("reserved", State::Cancelled),
        ("checked", State::Cancelled),
        ("awaiting_consent", State::Cancelled),
        ("submitted", State::PendingVerification),
        ("queued", State::PendingVerification),
        ("sent", State::PendingVerification),
    ] {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("journal.sqlite");
        let mut child = start(&path, step);
        let id = OperationId::parse(&result(&mut child)).unwrap();
        assert!(!child.wait().unwrap().success(), "{step}: it had to crash");

        let mut journal = open(&path);
        assert_eq!(
            journal.status(&profile("buyer"), &id, NOW).unwrap().state,
            expected,
            "{step}"
        );
        let again = journal
            .reserve(&profile("buyer"), &entry(7), &address("b1"), NOW)
            .unwrap();
        if expected == State::Cancelled {
            assert!(matches!(again, Reservation::Created(_)), "{step}");
            continue;
        }
        assert!(
            matches!(again, Reservation::Existing(_)),
            "{step}: a second payment"
        );
        assert!(
            journal.resend(&id, NOW).is_err(),
            "{step}: the signature is gone"
        );
        // What happened is decided by the chain, both ways.
        let request = journal.unresolved(NOW).unwrap().remove(0);
        if step == "submitted" {
            journal.reconcile(&expired_unused(request), NOW).unwrap();
            assert_eq!(
                journal.status(&profile("buyer"), &id, NOW).unwrap().state,
                State::NotCharged
            );
        } else {
            journal.reconcile(&bought(request), NOW).unwrap();
            assert_eq!(
                journal.status(&profile("buyer"), &id, NOW).unwrap().state,
                State::Verified
            );
        }
    }
}

#[test]
fn a_running_process_keeps_its_operation_until_it_dies() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("journal.sqlite");
    let mut child = start(&path, "alive");
    let id = OperationId::parse(&result(&mut child)).unwrap();
    let mut journal = open(&path);
    assert_ne!(
        journal.status(&profile("buyer"), &id, NOW).unwrap().state,
        State::Cancelled
    );
    drop(child.stdin.take());
    child.wait().unwrap();
    // The journal that is already open notices it too.
    assert_eq!(
        journal.status(&profile("buyer"), &id, NOW).unwrap().state,
        State::Cancelled
    );
}

#[test]
fn an_interrupted_migration_starts_again() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("journal.sqlite");
    let mut child = start(&path, "migration");
    assert!(!child.wait().unwrap().success());
    let left = std::fs::metadata(path.with_extension("sqlite-journal"))
        .unwrap()
        .len();
    assert!(
        left > 0,
        "the crash left no unfinished transaction, so the test proves nothing"
    );
    submitted(&mut open(&path));
}
