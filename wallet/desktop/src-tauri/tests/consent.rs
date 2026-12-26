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
use youknow_wallet_approval::{
    NoOwnerCheck, OwnerCheck, OwnerQuestion, OwnerRefusal, Refusal, Request,
};
use youknow_wallet_desktop::{ConsentDesk, Decision, PendingRequest, Screen, Serial, serve_page};

const NOW: u64 = 1_800_000_000;

#[derive(Default)]
struct Seen {
    announced: Option<PendingRequest>,
    opened: Vec<Serial>,
    closed: Vec<Serial>,
}
#[derive(Clone, Default)]
struct FakeScreen(Arc<Mutex<Seen>>);
impl Screen for FakeScreen {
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

fn request(kind: &str) -> Request {
    let vectors: Value =
        serde_json::from_str(include_str!("../../../tests/vectors/approvals.json")).unwrap();
    serde_json::from_value(vectors["requests"][kind].clone()).unwrap()
}

type Answer = JoinHandle<Result<u64, Refusal>>;

impl Stage {
    /// Asks and waits until the question is in the queue.
    async fn ask(&self, request: Request, serial: Serial) -> Answer {
        let desk = self.desk.clone();
        let answer = tokio::spawn(async move { desk.ask(request).await });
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
async fn outcome(answer: Answer) -> Result<u64, Refusal> {
    let answer = timeout(Duration::from_secs(5), answer).await;
    answer.unwrap().unwrap()
}

#[tokio::test]
async fn an_approval_leads_to_one_permit() {
    let stage = stage(Present);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    let id = request.request_id.as_str().to_owned();
    assert_eq!(stage.announced(), Some(id.clone()));
    assert!(stage.desk.review(&id.try_into().unwrap()));
    assert_eq!(stage.screen.0.lock().unwrap().opened, [1]);

    stage.decide(1, Decision::Approve).await;
    assert_eq!(outcome(answer).await, Ok(request.deadline));
    assert!(stage.is_over(1));
    assert_eq!(stage.announced(), None);
    assert!(stage.desk.gate().take(&request).is_ok());
    let again = stage.desk.gate().take(&request);
    assert_eq!(again.err(), Some(Refusal::Cancelled));
}

#[tokio::test]
async fn nobody_can_approve_without_a_proven_check_of_the_owner() {
    let stage = stage(NoOwnerCheck);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    stage.decide(1, Decision::Approve).await;
    assert_eq!(outcome(answer).await, Err(Refusal::IsolationUnverified));
    assert!(stage.desk.gate().take(&request).is_err());
}

#[tokio::test]
async fn a_refusal_ends_the_question_and_a_later_click_changes_nothing() {
    let stage = stage(Present);
    let request = request("open");
    let answer = stage.ask(request.clone(), 1).await;
    stage.decide(1, Decision::Decline).await;
    stage.decide(1, Decision::Approve).await;
    assert_eq!(outcome(answer).await, Err(Refusal::ConsentDeclined));
    assert!(stage.is_over(1));
    assert!(stage.desk.gate().take(&request).is_err());
}

#[tokio::test]
async fn the_window_closes_after_the_deadline() {
    let stage = stage(Present);
    let request = request("pay");
    let answer = stage.ask(request.clone(), 1).await;
    stage.time.store(request.deadline, Ordering::SeqCst);
    sleep(Duration::from_millis(600)).await;
    assert!(!answer.is_finished(), "the last second still counts");
    stage.time.store(request.deadline + 1, Ordering::SeqCst);
    assert_eq!(outcome(answer).await, Err(Refusal::ConsentExpired));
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
    stage.desk.gate().invalidate_profile("buyer");
    assert_eq!(outcome(answer).await, Err(Refusal::Cancelled));
    timeout(Duration::from_secs(5), deciding)
        .await
        .unwrap()
        .unwrap();
    assert!(stage.is_over(1));
    assert!(stage.desk.gate().take(&request).is_err());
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
    assert!(stage.desk.gate().take(&request).is_err());
}

#[tokio::test]
async fn requests_wait_for_their_turn() {
    let stage = stage(Present);
    let (pay, open) = (request("pay"), request("open"));
    let first = stage.ask(pay.clone(), 1).await;
    let second = stage.ask(open.clone(), 2).await;
    assert_eq!(stage.announced().as_deref(), Some(pay.request_id.as_str()));
    let open_id = open.request_id.as_str().to_owned().try_into().unwrap();
    assert!(!stage.desk.review(&open_id), "it is not announced yet");

    stage.decide(1, Decision::Decline).await;
    assert_eq!(outcome(first).await, Err(Refusal::ConsentDeclined));
    assert_eq!(stage.announced().as_deref(), Some(open.request_id.as_str()));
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
    stage.desk.gate().cancel(&request.request_id);
    assert_eq!(outcome(old).await, Err(Refusal::Cancelled));
    let new = stage.ask(request.clone(), 2).await;
    stage.decide(1, Decision::Approve).await;
    assert!(stage.desk.gate().take(&request).is_err());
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
