//! What the Wallet Service sees of the CLI, with a stand-in for the CLI, the store and the owner.

mod common;

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use common::{Installed, KEY, LIST, install};
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;
use youknow_wallet_coinbase::{
    Coinbase, Consent, Keys, Permit, StartReading, StartSigning, Started,
};
use youknow_wallet_host::{Cdp, CdpId, CdpPurpose, ProfileKey, Reply};
use youknow_wallet_ipc::ErrorCode;

/// Notes what was lent, and answers like the store of W05 when it is locked.
#[derive(Clone, Default)]
struct Store {
    lent: Arc<Mutex<Vec<&'static str>>>,
    is_locked: Arc<AtomicBool>,
}
impl Store {
    fn lend(&self, what: &'static str) -> Result<(), ErrorCode> {
        if self.is_locked.load(Ordering::SeqCst) {
            return Err(ErrorCode::WalletLocked);
        }
        self.lent.lock().unwrap().push(what);
        Ok(())
    }
}
impl Keys for Store {
    fn lend_api_key<'a>(&'a self, _: &'a ProfileKey, start: StartReading) -> Reply<'a, Started> {
        Box::pin(async move {
            self.lend("api key")?;
            Ok(start(KEY))
        })
    }
    fn lend_signing_keys<'a>(
        &'a self,
        profile: &'a ProfileKey,
        start: StartSigning,
    ) -> Reply<'a, Started> {
        assert_eq!(profile.generation.get(), 1);
        Box::pin(async move {
            self.lend("both")?;
            Ok(start(KEY, b"MARKER-WALLET-SECRET"))
        })
    }
}

/// One approval for `request()`.
#[derive(Clone)]
struct Owner {
    approvals: Arc<AtomicUsize>,
    cancelled: CancellationToken,
    deadline: u64,
    is_withdrawn_late: bool,
}
struct Approved {
    owner: Owner,
    call: Value,
    is_claimed: bool,
}
impl Consent for Owner {
    fn take(&self, wanted: &Value) -> Result<Box<dyn Permit>, ErrorCode> {
        if self.approvals.swap(0, Ordering::SeqCst) == 0 {
            return Err(ErrorCode::Cancelled);
        }
        if *wanted != request() {
            return Err(ErrorCode::OrderMismatch);
        }
        Ok(Box::new(Approved {
            owner: self.clone(),
            call: vectors()["calls"]["pay"].clone(),
            is_claimed: false,
        }))
    }
}
impl Permit for Approved {
    fn call(&self) -> (&str, &Value) {
        (self.call["tool"].as_str().unwrap(), &self.call["arguments"])
    }
    fn claim(&mut self, tool: &str, arguments: &Value) -> Result<(), ErrorCode> {
        if self.is_claimed || self.call() != (tool, arguments) {
            return Err(ErrorCode::Cancelled);
        }
        self.is_claimed = true;
        Ok(())
    }
    fn cancelled(&self) -> CancellationToken {
        self.owner.cancelled.clone()
    }
    fn deadline(&self) -> u64 {
        self.owner.deadline
    }
    fn release(self: Box<Self>) -> Result<(), ErrorCode> {
        if self.owner.is_withdrawn_late {
            Err(ErrorCode::Cancelled)
        } else {
            Ok(())
        }
    }
}

fn vectors() -> Value {
    serde_json::from_str(include_str!("../../../../tests/vectors/approvals.json")).unwrap()
}
fn request() -> Value {
    vectors()["requests"]["pay"].clone()
}
fn signature_call() -> Value {
    let call = &vectors()["calls"]["pay"];
    let params = json!({ "name": call["tool"], "arguments": call["arguments"] });
    json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": params })
}
fn sign() -> CdpPurpose {
    CdpPurpose::Sign { request: request() }
}
fn read() -> CdpPurpose {
    let profile = serde_json::from_value(request()["caller"]["profile"].clone()).unwrap();
    CdpPurpose::ReadAccount { profile }
}
fn list() -> Value {
    serde_json::from_str(LIST).unwrap()
}
fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.unwrap().as_secs()
}

struct Desk {
    coinbase: Coinbase,
    store: Store,
    owner: Owner,
    _folder: tempfile::TempDir,
}
fn desk(scenario: &Value, change: impl FnOnce(&mut Installed, &mut Owner)) -> Desk {
    let mut installed = install(scenario);
    let store = Store::default();
    let mut owner = Owner {
        approvals: Arc::new(AtomicUsize::new(1)),
        cancelled: CancellationToken::new(),
        deadline: now() + 60,
        is_withdrawn_late: false,
    };
    change(&mut installed, &mut owner);
    let (keys, consent) = (Box::new(store.clone()), Box::new(owner.clone()));
    Desk {
        coinbase: Coinbase::new(installed.cli.clone(), keys, consent),
        store,
        owner,
        _folder: installed.folder,
    }
}
fn signing(change: impl FnOnce(&mut Installed, &mut Owner)) -> Desk {
    let scenario = json!({ "signs": true, "signature": "0x51" });
    desk(&scenario, change)
}
/// The CLI gets the call and never answers.
fn hanging(change: impl FnOnce(&mut Installed, &mut Owner)) -> Desk {
    let tool = vectors()["calls"]["pay"]["tool"].clone();
    let fault = json!({ tool.as_str().unwrap(): { "kind": "hang" } });
    desk(&json!({ "faults": fault }), change)
}

impl Desk {
    async fn ask(&self, id: &CdpId, message: Value) -> Result<Option<Value>, ErrorCode> {
        self.coinbase.exchange(id, message).await
    }
    fn lent(&self) -> Vec<&'static str> {
        self.store.lent.lock().unwrap().clone()
    }
}

#[tokio::test]
async fn reads_with_the_api_key_alone() {
    let desk = desk(&json!({ "accounts": [[]] }), |_, _| {});
    let id = desk.coinbase.open(read()).await.unwrap();
    let hello = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
    assert_eq!(desk.ask(&id, hello).await, Ok(None));
    let answer = desk.ask(&id, list()).await.unwrap().unwrap();
    assert_eq!(answer["id"], 3);
    assert_eq!(desk.lent(), ["api key"]);

    let refused = desk.ask(&id, signature_call()).await;
    assert_eq!(refused, Err(ErrorCode::ProviderUnavailable));
    let ended = desk.ask(&id, list()).await;
    assert_eq!(ended, Err(ErrorCode::ProviderUnavailable));
}

#[tokio::test]
async fn signs_once_for_one_approval() {
    let desk = signing(|_, _| {});
    let id = desk.coinbase.open(sign()).await.unwrap();
    let answer = desk.ask(&id, signature_call()).await.unwrap().unwrap();
    assert!(answer.to_string().contains("0x51"), "{answer}");
    assert_eq!(desk.lent(), ["both"]);

    let again = desk.ask(&id, signature_call()).await;
    assert_eq!(again, Err(ErrorCode::ProviderUnavailable));
    let second = desk.coinbase.open(sign()).await.err();
    assert_eq!(second, Some(ErrorCode::Cancelled));
    assert_eq!(desk.lent(), ["both"]);
}

#[tokio::test]
async fn lends_no_key_for_a_changed_request() {
    let desk = signing(|_, _| {});
    let mut request = request();
    request["action"]["authorization"]["value"] = json!("50001");
    let refused = desk.coinbase.open(CdpPurpose::Sign { request }).await.err();
    assert_eq!(refused, Some(ErrorCode::OrderMismatch));
    let right = desk.coinbase.open(sign()).await.err();
    assert_eq!(right, Some(ErrorCode::Cancelled));
    assert!(desk.lent().is_empty());
}

#[tokio::test]
async fn passes_on_only_the_approved_call() {
    let mut changed = signature_call();
    changed["params"]["arguments"]["message"]["value"] = json!("50001");
    for wrong in [changed, list()] {
        let desk = signing(|_, _| {});
        let id = desk.coinbase.open(sign()).await.unwrap();
        assert_eq!(desk.ask(&id, wrong).await, Err(ErrorCode::Cancelled));
        assert!(desk.ask(&id, signature_call()).await.is_err());
    }
}

#[tokio::test]
async fn keeps_a_signature_that_came_too_late() {
    let desk = signing(|_, owner| owner.is_withdrawn_late = true);
    let id = desk.coinbase.open(sign()).await.unwrap();
    let late = desk.ask(&id, signature_call()).await;
    assert_eq!(late, Err(ErrorCode::Cancelled));
}

#[tokio::test]
async fn stops_when_the_approval_ends() {
    let started = Instant::now();
    let desk = hanging(|_, _| {});
    let id = desk.coinbase.open(sign()).await.unwrap();
    let withdraw = async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        desk.owner.cancelled.cancel();
    };
    let (answer, ()) = tokio::join!(desk.ask(&id, signature_call()), withdraw);
    assert_eq!(answer, Err(ErrorCode::Cancelled));

    let desk = hanging(|_, owner| owner.deadline = now());
    let id = desk.coinbase.open(sign()).await.unwrap();
    let answer = desk.ask(&id, signature_call()).await;
    assert_eq!(answer, Err(ErrorCode::ConsentExpired));
    assert!(started.elapsed() < Duration::from_secs(10));
}

#[tokio::test]
async fn stops_when_the_service_closes_it_or_ends() {
    for ends_all in [false, true] {
        let desk = hanging(|_, _| {});
        let id = desk.coinbase.open(sign()).await.unwrap();
        let close = async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            if ends_all {
                desk.coinbase.close_all();
            } else {
                desk.coinbase.close(&id);
            }
        };
        let (answer, ()) = tokio::join!(desk.ask(&id, signature_call()), close);
        assert_eq!(answer, Err(ErrorCode::ProviderUnavailable));
    }
}

#[tokio::test]
async fn does_not_keep_a_cli_for_ever() {
    let desk = desk(&json!({ "accounts": [[]] }), |installed, _| {
        installed.cli.session_timeout = Duration::from_millis(500);
    });
    let id = desk.coinbase.open(read()).await.unwrap();
    tokio::time::sleep(Duration::from_millis(800)).await;
    let ended = desk.ask(&id, list()).await;
    assert_eq!(ended, Err(ErrorCode::ProviderUnavailable));
}

#[tokio::test]
async fn says_why_there_are_no_keys() {
    let desk = signing(|_, _| {});
    desk.store.is_locked.store(true, Ordering::SeqCst);
    for purpose in [read(), sign()] {
        let refused = desk.coinbase.open(purpose).await.err();
        assert_eq!(refused, Some(ErrorCode::WalletLocked));
    }
    let unknown = CdpId::random();
    let refused = desk.ask(&unknown, list()).await;
    assert_eq!(refused, Err(ErrorCode::ProviderUnavailable));
}
