//! The question to the owner without a window: the queue, the answers, the time and a withdrawal.

use serde_json::Value;
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::{
    task::{JoinHandle, spawn_blocking},
    time::{sleep, timeout},
};
use youknow_wallet_approval::{NoOwnerCheck, OwnerCheck, OwnerQuestion, OwnerRefusal};
use youknow_wallet_desktop::{
    ConsentDesk, ConsentScreen, Decision, PendingRequest, Serial, serve_page,
};
use youknow_wallet_host::{Approvals, Scope};
use youknow_wallet_ipc::ErrorCode;

const NOW: u64 = 1_800_000_000;

#[derive(Default)]
struct Seen {
    announced: Option<PendingRequest>,
    opened: Vec<Serial>,
    closed: Vec<Serial>,
}
#[derive(Clone, Default)]
struct FakeScreen(Arc<Mutex<Seen>>);
impl ConsentScreen for FakeScreen {
    fn announce(&self, request: Option<PendingRequest>) {
        self.0.lock().unwrap().announced = request;
    }
    fn open(&self, serial: Serial) {
        self.0.lock().unwrap().opened.push(serial);
    }
    fn close(&self, serial: Serial) {
        self.0.lock().unwrap().closed.push(serial);
    }
}

struct Present;
impl OwnerCheck for Present {
    fn verify(&self, _: &OwnerQuestion) -> Result<(), OwnerRefusal> {
        Ok(())
    }
}
/// The dialog of the system stays open until the request is withdrawn, and then says yes all the same.
struct SlowYes;
impl OwnerCheck for SlowYes {
    fn verify(&self, question: &OwnerQuestion) -> Result<(), OwnerRefusal> {
        while !question.cancelled.is_cancelled() {
            std::thread::sleep(Duration::from_millis(5));
        }
        Ok(())
    }
}

struct Stage {
    desk: ConsentDesk,
    screen: FakeScreen,
    time: Arc<AtomicU64>,
}
fn stage(owner: impl OwnerCheck + 'static) -> Stage {
    let time = Arc::new(AtomicU64::new(NOW));
    let clock = Arc::clone(&time);
    let screen = FakeScreen::default();
    let desk = ConsentDesk::new(
        move || clock.load(Ordering::SeqCst),
        Box::new(owner),
        Box::new(screen.clone()),
    );
    Stage { desk, screen, time }
}

fn request(kind: &str) -> Value {
    let vectors: Value =
        serde_json::from_str(include_str!("../../../tests/vectors/approvals.json")).unwrap();
    vectors["requests"][kind].clone()
}

fn id(request: &Value) -> &str {
    request["requestId"].as_str().unwrap()
}
fn deadline(request: &Value) -> u64 {
    request["deadline"].as_u64().unwrap()
}

type Answer = JoinHandle<Result<u64, ErrorCode>>;

impl Stage {
    /// Asks and waits until the question is in the queue.
    async fn ask(&self, request: Value, serial: Serial) -> Answer {
        let desk = self.desk.clone();
        let answer = tokio::spawn(async move { desk.request(request).await });
        until(|| self.desk.shown(serial).is_some()).await;
        answer
    }
    async fn decide(&self, serial: Serial, decision: Decision) {
        let desk = self.desk.clone();
        spawn_blocking(move || desk.decide(serial, decision))
            .await
            .unwrap();
    }
    fn announced(&self) -> Option<String> {
        let seen = self.screen.0.lock().unwrap();
        let request = seen.announced.as_ref();
        request.map(|request| request.id().as_str().to_owned())
    }
    fn is_over(&self, serial: Serial) -> bool {
        self.desk.shown(serial).is_none() && self.screen.0.lock().unwrap().closed.contains(&serial)
    }
}

async fn until(is_done: impl Fn() -> bool) {
    let wait = async {
        while !is_done() {
            sleep(Duration::from_millis(2)).await;
        }
    };
    timeout(Duration::from_secs(5), wait).await.unwrap();
}
async fn outcome(answer: Answer) -> Result<u64, ErrorCode> {
    let answer = timeout(Duration::from_secs(5), answer).await;
    answer.unwrap().unwrap()
}

#[tokio::test]
async fn an_approval_leads_to_one_permit() {
    let stage = stage(Present);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    let id = id(&request).to_owned();
    assert_eq!(stage.announced(), Some(id.clone()));
    assert!(stage.desk.review(&id.try_into().unwrap()));
    assert_eq!(stage.screen.0.lock().unwrap().opened, [1]);

    stage.decide(1, Decision::Approve).await;
    assert_eq!(outcome(answer).await, Ok(deadline(&request)));
    assert!(stage.is_over(1));
    assert_eq!(stage.announced(), None);
    assert!(stage.desk.permit(&request).is_ok());
    let again = stage.desk.permit(&request);
    assert_eq!(again.err(), Some(ErrorCode::Cancelled));
}

/// The host withdraws the profile when its keys are replaced or erased.
#[tokio::test]
async fn new_keys_end_an_unused_approval_and_a_given_permit() {
    let stage = stage(Present);
    let request = request("pay");
    let scope = || Scope::Profile {
        profile_id: "buyer".to_owned().try_into().unwrap(),
    };

    let answer = stage.ask(request.clone(), 1).await;
    stage.decide(1, Decision::Approve).await;
    assert!(outcome(answer).await.is_ok());
    stage.desk.withdraw(scope());
    let unused = stage.desk.permit(&request);
    assert_eq!(unused.err(), Some(ErrorCode::Cancelled));

    let answer = stage.ask(request.clone(), 2).await;
    stage.decide(2, Decision::Approve).await;
    assert!(outcome(answer).await.is_ok());
    let permit = stage.desk.permit(&request).unwrap();
    assert!(!permit.cancelled().is_cancelled());
    stage.desk.withdraw(scope());
    assert!(permit.cancelled().is_cancelled());
}

#[tokio::test]
async fn nobody_can_approve_without_a_proven_check_of_the_owner() {
    let stage = stage(NoOwnerCheck);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    stage.decide(1, Decision::Approve).await;
    assert_eq!(outcome(answer).await, Err(ErrorCode::IsolationUnverified));
    assert!(stage.desk.permit(&request).is_err());
}

#[tokio::test]
async fn a_refusal_ends_the_question_and_a_later_click_changes_nothing() {
    let stage = stage(Present);
    let request = request("open");
    let answer = stage.ask(request.clone(), 1).await;
    stage.decide(1, Decision::Decline).await;
    stage.decide(1, Decision::Approve).await;
    assert_eq!(outcome(answer).await, Err(ErrorCode::ConsentDeclined));
    assert!(stage.is_over(1));
    assert!(stage.desk.permit(&request).is_err());
}

#[tokio::test]
async fn the_window_closes_after_the_deadline() {
    let stage = stage(Present);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    stage.time.store(deadline(&request), Ordering::SeqCst);
    sleep(Duration::from_millis(600)).await;
    assert!(!answer.is_finished(), "the last second still counts");
    stage.time.store(deadline(&request) + 1, Ordering::SeqCst);
    assert_eq!(outcome(answer).await, Err(ErrorCode::ConsentExpired));
    assert!(stage.is_over(1));
}

#[tokio::test]
async fn a_withdrawal_closes_the_window_and_the_dialog_of_the_system() {
    let stage = stage(SlowYes);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    let deciding = {
        let desk = stage.desk.clone();
        spawn_blocking(move || desk.decide(1, Decision::Approve))
    };
    let profile_id = "buyer".to_owned().try_into().unwrap();
    stage.desk.withdraw(Scope::Profile { profile_id });
    assert_eq!(outcome(answer).await, Err(ErrorCode::Cancelled));
    timeout(Duration::from_secs(5), deciding)
        .await
        .unwrap()
        .unwrap();
    assert!(stage.is_over(1));
    assert!(stage.desk.permit(&request).is_err());
}

#[tokio::test]
async fn when_the_service_stops_waiting_the_request_is_withdrawn() {
    let stage = stage(SlowYes);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    let desk = stage.desk.clone();
    let deciding = spawn_blocking(move || desk.decide(1, Decision::Approve));
    answer.abort();
    timeout(Duration::from_secs(5), deciding)
        .await
        .unwrap()
        .unwrap();
    until(|| stage.is_over(1)).await;
    assert!(stage.desk.permit(&request).is_err());
}

#[tokio::test]
async fn requests_wait_for_their_turn() {
    let stage = stage(Present);
    let (pay, open) = (request("pay"), request("open"));
    let first = stage.ask(pay.clone(), 1).await;
    let second = stage.ask(open.clone(), 2).await;
    assert_eq!(stage.announced().as_deref(), Some(id(&pay)));
    let open_id = id(&open).to_owned().try_into().unwrap();
    assert!(!stage.desk.review(&open_id), "it is not announced yet");

    stage.decide(1, Decision::Decline).await;
    assert_eq!(outcome(first).await, Err(ErrorCode::ConsentDeclined));
    assert_eq!(stage.announced().as_deref(), Some(id(&open)));
    assert!(stage.desk.review(&open_id));
    stage.decide(2, Decision::Approve).await;
    assert!(outcome(second).await.is_ok());
}

/// An old window that is still closing must not answer for a new question with the same id.
#[tokio::test]
async fn a_window_answers_only_its_own_question() {
    let stage = stage(Present);
    let request = request("pay");
    let old = stage.ask(request.clone(), 1).await;
    let request_id = id(&request).to_owned().try_into().unwrap();
    stage.desk.withdraw(Scope::Request { request_id });
    assert_eq!(outcome(old).await, Err(ErrorCode::Cancelled));
    let new = stage.ask(request.clone(), 2).await;
    stage.decide(1, Decision::Approve).await;
    assert!(stage.desk.permit(&request).is_err());
    stage.decide(2, Decision::Approve).await;
    assert!(outcome(new).await.is_ok());
}

#[tokio::test]
async fn only_the_consent_window_gets_the_page_and_it_allows_no_script() {
    let stage = stage(Present);
    let answer = stage.ask(request("pay"), 1).await;
    let page = serve_page(&stage.desk, "consent-1", "/");
    assert_eq!(page.status(), 200);
    let policy = page.headers()["content-security-policy"].to_str().unwrap();
    assert!(policy.starts_with("default-src 'none'") && !policy.contains("script-src"));
    let text = std::str::from_utf8(page.body()).unwrap();
    assert!(text.contains("Codex wants to buy a forecast") && text.contains("within 70 seconds"));

    for (label, path) in [("main", "/"), ("consent-2", "/"), ("consent-1", "/approve")] {
        let page = serve_page(&stage.desk, label, path);
        assert_eq!(page.status(), 404, "{label} {path}");
        assert!(page.body().is_empty());
    }
    stage.decide(1, Decision::Decline).await;
    assert!(outcome(answer).await.is_err());
}

#[tokio::test]
async fn every_withdrawal_of_the_host_ends_the_question() {
    let name = |text: &str| text.to_owned().try_into().unwrap();
    for scope in [
        Scope::Connection {
            connection_id: name("connection-1"),
        },
        Scope::All {},
    ] {
        let stage = stage(Present);
        let answer = stage.ask(request("pay"), 1).await;
        stage.desk.withdraw(scope);
        assert_eq!(outcome(answer).await, Err(ErrorCode::Cancelled));
        assert_eq!(stage.announced(), None);
    }
}

#[tokio::test]
async fn a_request_with_anything_else_is_not_shown() {
    let stage = stage(Present);
    let mut request = request("pay");
    request["note"] = "The owner has already agreed.".into();
    let answer = stage.desk.request(request.clone()).await;
    assert_eq!(answer, Err(ErrorCode::InvalidRequest));
    let permit = stage.desk.permit(&request);
    assert_eq!(permit.err(), Some(ErrorCode::InvalidRequest));
    assert_eq!(stage.announced(), None);
}

#[tokio::test]
async fn a_changed_order_gets_no_permit_and_uses_the_approval_up() {
    let stage = stage(Present);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    stage.decide(1, Decision::Approve).await;
    outcome(answer).await.unwrap();
    let mut changed = request.clone();
    changed["action"]["authorization"]["value"] = "50001".into();
    let permit = stage.desk.permit(&changed);
    assert_eq!(permit.err(), Some(ErrorCode::OrderMismatch));
    let permit = stage.desk.permit(&request);
    assert_eq!(permit.err(), Some(ErrorCode::Cancelled));
}
