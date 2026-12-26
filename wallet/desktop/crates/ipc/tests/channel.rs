//! The service end over a real socket or pipe of this system, against the messages that TypeScript is tested with.

use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    },
    time::Duration,
};
use tokio::{io::AsyncWriteExt, time::timeout};
use tokio_util::sync::CancellationToken;
use youknow_wallet_ipc::*;

fn vectors() -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../tests/vectors/ipc-v1.json");
    serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
}
fn list(vectors: &Value, name: &str) -> Vec<Value> {
    let found = vectors[name].as_array().unwrap().clone();
    assert!(!found.is_empty());
    found
}
fn from_hex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).unwrap())
        .collect()
}
fn value<T: TryFrom<String>>(text: impl Into<String>) -> T {
    T::try_from(text.into()).unwrap_or_else(|_| panic!("a wrong test value"))
}

struct Caller {
    generation: u32,
}

/// Lets in one installation and one profile, or nobody.
struct FakeGuard {
    refuses: bool,
}
impl Guard for FakeGuard {
    type Caller = Caller;
    async fn verify_peer(&self, _: &PeerEvidence, hello: &Hello) -> Result<Caller, WireError> {
        let is_known =
            hello.installation_id.as_str() == "install-1" && hello.profile_id.as_str() == "buyer";
        if self.refuses || !is_known {
            return Err(ErrorCode::Unbound.into());
        }
        Ok(Caller { generation: 1 })
    }
}

/// Answers with the values of the vectors.
struct FakeService {
    generation: AtomicU32,
    was_cancelled: Arc<tokio::sync::Notify>,
}
fn market() -> String {
    "0xbc998949ca83db2b051a9fe3d9332c66830d9093".into()
}
fn entry() -> Reference {
    value(format!("84532/{}/7", market()))
}
fn operation() -> OperationId {
    value(format!("op_{}", "0a".repeat(16)))
}
impl WalletService for FakeService {
    type Caller = Caller;
    fn generation(&self, caller: &Caller) -> u32 {
        caller.generation
    }
    fn is_current(&self, caller: &Caller) -> bool {
        self.generation.load(Ordering::SeqCst) == caller.generation
    }
    async fn setup_wallet(
        &self,
        _: &Caller,
        _: CancellationToken,
    ) -> Result<SetupState, WireError> {
        Ok(SetupState {
            state: ProfileState::Unconfigured,
        })
    }
    async fn get_wallet(&self, _: &Caller, _: CancellationToken) -> Result<Wallet, WireError> {
        panic!("MARKER-KEY-SECRET")
    }
    async fn buy_forecast(
        &self,
        _: &Caller,
        input: BuyForecast,
        cancel: CancellationToken,
    ) -> Result<Purchase, WireError> {
        assert_eq!(input.entry, entry());
        if input.max_price.as_str() == "1" {
            cancel.cancelled().await;
            self.was_cancelled.notify_one();
            return Err(ErrorCode::Cancelled.into());
        }
        // The profile changes while the purchase is being reserved.
        self.generation.store(2, Ordering::SeqCst);
        Ok(Purchase {
            operation_id: operation(),
            state: PurchaseState::Reserved,
        })
    }
    async fn get_purchase_status(
        &self,
        _: &Caller,
        _: GetPurchaseStatus,
        _: CancellationToken,
    ) -> Result<PurchaseStatus, WireError> {
        Err(WireError {
            code: ErrorCode::RateLimited,
            retry_after_seconds: Some(60),
        })
    }
    async fn open_forecast(
        &self,
        _: &Caller,
        _: OpenForecast,
        _: CancellationToken,
    ) -> Result<Opening, WireError> {
        self.generation.store(2, Ordering::SeqCst);
        Ok(Opening::Wait {
            entry: entry(),
            opens_at: 1,
            retry_after_seconds: 1,
        })
    }
}

struct Stage {
    endpoint: Endpoint,
    service: Arc<FakeService>,
    work: tokio::task::JoinHandle<()>,
    _home: tempfile::TempDir,
}
impl Drop for Stage {
    fn drop(&mut self) {
        self.work.abort();
    }
}
fn stage_with(guard: FakeGuard) -> Stage {
    let home = tempfile::tempdir().unwrap();
    let endpoint = Endpoint::new(home.path(), &Name::random_short());
    let service = Arc::new(FakeService {
        generation: AtomicU32::new(1),
        was_cancelled: Arc::default(),
    });
    let listener = endpoint.bind().unwrap();
    let work = tokio::spawn(run(listener, Arc::new(guard), Arc::clone(&service)));
    Stage {
        endpoint,
        service,
        work,
        _home: home,
    }
}
fn stage() -> Stage {
    stage_with(FakeGuard { refuses: false })
}

/// Temporary folders of macOS leave little of the 103 bytes that the path of a socket may have.
trait Short {
    fn random_short() -> Name;
}
impl Short for Name {
    fn random_short() -> Name {
        value(&Name::random().as_str()[..8])
    }
}

struct Client {
    stream: interprocess::local_socket::tokio::Stream,
    next: u32,
}
impl Client {
    async fn connect(stage: &Stage) -> Self {
        use interprocess::local_socket::{
            GenericFilePath, ToFsName, tokio::Stream, traits::tokio::Stream as _,
        };
        let name = stage
            .endpoint
            .address()
            .to_fs_name::<GenericFilePath>()
            .unwrap();
        Self {
            stream: Stream::connect(name).await.unwrap(),
            next: 0,
        }
    }
    async fn bound(stage: &Stage) -> (Self, String) {
        let mut client = Self::connect(stage).await;
        let answer = client.ask("hello", None, hello()).await;
        let session = answer["result"]["session"].as_str().unwrap().to_owned();
        (client, session)
    }
    async fn send(&mut self, message: &Value) {
        let frame = encode_frame(message).unwrap();
        self.stream.write_all(&frame).await.unwrap();
    }
    /// `None` when the service has closed the connection.
    async fn receive(&mut self) -> Option<Value> {
        timeout(Duration::from_secs(8), read_frame(&mut self.stream))
            .await
            .expect("an answer or the end")
            .ok()
    }
    fn id(&mut self) -> String {
        self.next += 1;
        format!("{:032x}", self.next)
    }
    async fn ask(&mut self, op: &str, session: Option<&str>, payload: Value) -> Value {
        let mut message = json!({ "v": 1, "id": self.id(), "op": op, "payload": payload });
        if let Some(session) = session {
            message["session"] = session.into();
        }
        self.send(&message).await;
        let answer = self.receive().await.unwrap();
        assert_eq!(answer["id"], message["id"]);
        assert_eq!(answer["op"], op);
        answer
    }
}
fn hello() -> Value {
    json!({ "installationId": "install-1", "profileId": "buyer" })
}
fn buy(max_price: &str) -> Value {
    json!({ "entry": entry(), "maxPrice": max_price })
}

#[tokio::test]
async fn frames_are_those_of_typescript() {
    let vectors = vectors();
    for frame in list(&vectors, "frames") {
        let bytes = from_hex(frame["hex"].as_str().unwrap());
        assert_eq!(encode_frame(&frame["json"]).unwrap(), bytes);
        assert_eq!(read_frame(&mut &bytes[..]).await.unwrap(), frame["json"]);
    }
    for frame in list(&vectors, "invalidFrames") {
        let bytes = from_hex(frame["hex"].as_str().unwrap());
        assert!(
            !matches!(
                read_frame(&mut &bytes[..]).await,
                Ok(_) | Err(FrameError::Closed)
            ),
            "{}",
            frame["name"]
        );
    }
}

#[test]
fn requests_are_those_of_typescript() {
    let vectors = vectors();
    for case in list(&vectors, "validRequests") {
        assert!(
            Request::read(case["message"].clone()).is_some(),
            "{}",
            case["name"]
        );
    }
    for case in list(&vectors, "invalidRequests") {
        assert!(
            Request::read(case["message"].clone()).is_none(),
            "{}",
            case["name"]
        );
    }
}

#[test]
fn answers_are_those_of_typescript() {
    let market_address: Address = value(market());
    let answers: Vec<(&str, Result<Answer, WireError>)> = vec![
        (
            "hello",
            Ok(Answer::Hello {
                session: value("5e".repeat(32)),
                generation: 1,
            }),
        ),
        (
            "cancel",
            Ok(Answer::Cancel {
                outcome: CancelOutcome::Requested,
            }),
        ),
        (
            "setup_wallet",
            Ok(Answer::SetupWallet(SetupState {
                state: ProfileState::Unconfigured,
            })),
        ),
        (
            "get_wallet",
            Ok(Answer::GetWallet(Wallet {
                state: ProfileState::Ready,
                chain_id: 84_532,
                address: Some(value(format!("0x{}", "b1".repeat(20)))),
                balance: Some(value("1000000")),
                can_buy: true,
                max_price: Some(value("1000000")),
                markets: vec![market_address],
                checks: Checks {
                    address: true,
                    policy: true,
                    signature: false,
                },
            })),
        ),
        (
            "buy_forecast",
            Ok(Answer::BuyForecast(Purchase {
                operation_id: operation(),
                state: PurchaseState::Reserved,
            })),
        ),
        ("a refusal", Err(ErrorCode::OrderMismatch.into())),
        (
            "a refusal with a delay",
            Err(WireError {
                code: ErrorCode::RateLimited,
                retry_after_seconds: Some(60),
            }),
        ),
    ];
    let vectors = list(&vectors(), "validResponses");
    let find = |name: &str| {
        let case = vectors.iter().find(|case| case["name"] == name);
        case.unwrap_or_else(|| panic!("no vector {name}"))["message"].clone()
    };
    for (name, answer) in answers {
        let message = find(name);
        let head = Head::read(&message).unwrap();
        let written = serde_json::to_value(Response::new(&head, &answer)).unwrap();
        assert_eq!(written, message, "{name}");
    }
    // These two are read back from the vector, so that every field of it is needed.
    let sent = find("get_purchase_status");
    let status = Answer::GetPurchaseStatus(PurchaseStatus {
        operation_id: operation(),
        state: PurchaseState::Sent,
        entry: entry(),
        tx_hash: sent["result"]["txHash"].as_str().map(value),
        opens_at: sent["result"]["opensAt"].as_u64(),
    });
    assert_eq!(serde_json::to_value(status).unwrap(), sent["result"]);
    let open = &find("open_forecast")["result"];
    let forecast = open["forecast"].as_array().unwrap().iter();
    let opening = Answer::OpenForecast(Opening::Open {
        entry: entry(),
        round: value(open["round"].as_str().unwrap()),
        seller: value(open["seller"].as_str().unwrap()),
        forecast: forecast
            .map(|one| AssetForecast {
                asset: one["asset"].as_str().unwrap().into(),
                probability: one["probability"].as_u64().unwrap().try_into().unwrap(),
                is_unsure: one["isUnsure"].as_bool().unwrap(),
            })
            .collect(),
    });
    assert_eq!(&serde_json::to_value(opening).unwrap(), open);
    let wait = Answer::OpenForecast(Opening::Wait {
        entry: entry(),
        opens_at: 1_800_000_100,
        retry_after_seconds: 100,
    });
    assert_eq!(
        serde_json::to_value(wait).unwrap(),
        find("open_forecast, too early")["result"]
    );
}

/// Every code, state and tool of the TypeScript contract has its twin here. Reading the source is crude, but a code that
/// only one side knows would reach the agent as a broken connection.
#[test]
fn codes_and_states_are_those_of_typescript() {
    let read = |name: &str| {
        let folder =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../src/contracts/public");
        std::fs::read_to_string(folder.join(name)).unwrap()
    };
    let between = |text: &str, start: &str, end: &str| {
        let from = text.find(start).unwrap() + start.len();
        text[from..from + text[from..].find(end).unwrap()].to_owned()
    };
    let is_word =
        |word: &str| !word.is_empty() && word.bytes().all(|b| b.is_ascii_lowercase() || b == b'_');

    let errors = between(&read("errors.ts"), "errorTexts = {", "} as const");
    let codes: Vec<_> = errors
        .lines()
        .filter_map(|line| line.strip_prefix("  ")?.split(':').next())
        .filter(|word| is_word(word))
        .map(str::to_owned)
        .collect();
    assert!(codes.len() >= 30, "{codes:?}");
    for code in &codes {
        assert!(
            serde_json::from_value::<ErrorCode>(json!(code)).is_ok(),
            "{code}"
        );
    }

    let states = read("states.ts");
    let quoted = |name: &str| -> Vec<Value> {
        let block = between(&states, &format!("{name} = ["), "] as const");
        let words = block
            .lines()
            .filter_map(|line| line.trim().strip_prefix('"'));
        words
            .filter_map(|line| line.split('"').next())
            .map(|word| json!(word))
            .collect()
    };
    let (profile, purchase) = (quoted("profileStates"), quoted("purchaseStates"));
    assert_eq!((profile.len(), purchase.len()), (8, 12));
    for state in profile {
        assert!(
            serde_json::from_value::<ProfileState>(state.clone()).is_ok(),
            "{state}"
        );
    }
    for state in purchase {
        assert!(
            serde_json::from_value::<PurchaseState>(state.clone()).is_ok(),
            "{state}"
        );
    }
}

#[tokio::test]
async fn a_known_agent_gets_the_setup_state() {
    let stage = stage();
    let (mut client, session) = Client::bound(&stage).await;
    let answer = client.ask("setup_wallet", Some(&session), json!({})).await;
    assert_eq!(answer["result"], json!({ "state": "unconfigured" }));
}

#[tokio::test]
async fn refuses_an_unrelated_process_and_a_wrong_profile() {
    let closed = stage_with(FakeGuard { refuses: true });
    let mut client = Client::connect(&closed).await;
    let answer = client.ask("hello", None, hello()).await;
    assert_eq!(answer["error"], json!({ "code": "unbound" }));

    let stage = stage();
    for wrong in [
        json!({ "installationId": "install-1", "profileId": "seller" }),
        json!({ "installationId": "install-2", "profileId": "buyer" }),
    ] {
        let mut client = Client::connect(&stage).await;
        let answer = client.ask("hello", None, wrong).await;
        assert_eq!(answer["error"], json!({ "code": "unbound" }));
    }
}

#[tokio::test]
async fn a_session_is_good_only_on_its_own_connection() {
    let stage = stage();
    let (_first, stolen) = Client::bound(&stage).await;
    let mut stranger = Client::connect(&stage).await;
    let answer = stranger.ask("setup_wallet", Some(&stolen), json!({})).await;
    assert_eq!(answer["error"]["code"], "unbound");
    let (mut second, _) = Client::bound(&stage).await;
    let answer = second.ask("setup_wallet", Some(&stolen), json!({})).await;
    assert_eq!(answer["error"]["code"], "unbound");
}

#[tokio::test]
async fn refuses_what_has_no_place_in_the_protocol() {
    let stage = stage();
    let (mut client, session) = Client::bound(&stage).await;
    for (op, payload) in [
        ("setup_wallet", json!({ "path": "/tmp/key.json" })),
        ("setup_wallet", json!({ "command": "id" })),
        ("setup_wallet", json!([])),
        (
            "open_forecast",
            json!({ "entry": entry(), "message": "text to sign" }),
        ),
        (
            "buy_forecast",
            json!({ "entry": entry(), "maxPrice": "1", "approval": true }),
        ),
        ("sign_typed_data", json!({})),
        ("get_rules", json!({})),
    ] {
        let answer = client.ask(op, Some(&session), payload).await;
        assert_eq!(
            answer["error"],
            json!({ "code": "invalid_request" }),
            "{op}"
        );
    }
}

#[tokio::test]
async fn closes_on_replay_another_version_and_a_broken_frame() {
    let stage = stage();
    let (mut client, session) = Client::bound(&stage).await;
    let message = json!({
        "v": 1, "id": "f".repeat(32), "op": "setup_wallet", "session": session, "payload": {}
    });
    client.send(&message).await;
    assert!(client.receive().await.is_some());
    client.send(&message).await;
    assert_eq!(client.receive().await, None);

    let mut client = Client::connect(&stage).await;
    let answer = json!({ "v": 2, "id": "f".repeat(32), "op": "new_thing" });
    client.send(&answer).await;
    let answer = client.receive().await.unwrap();
    assert_eq!(answer["error"]["code"], "unsupported_version");
    assert_eq!(client.receive().await, None);

    let mut client = Client::connect(&stage).await;
    client.stream.write_all(&[0, 1, 0, 1]).await.unwrap();
    assert_eq!(client.receive().await, None);
}

#[tokio::test]
async fn closes_a_connection_that_does_not_introduce_itself() {
    let stage = stage();
    let mut client = Client::connect(&stage).await;
    assert_eq!(client.receive().await, None);
}

#[tokio::test]
async fn a_failure_in_the_service_says_nothing() {
    let stage = stage();
    let (mut client, session) = Client::bound(&stage).await;
    let answer = client.ask("get_wallet", Some(&session), json!({})).await;
    assert_eq!(answer["error"], json!({ "code": "internal" }));
    let answer = client.ask("setup_wallet", Some(&session), json!({})).await;
    assert_eq!(answer["ok"], true);
}

#[tokio::test]
async fn cancels_a_waiting_call() {
    let stage = stage();
    let (mut client, session) = Client::bound(&stage).await;
    let id = "e".repeat(32);
    client
        .send(&json!({ "v": 1, "id": id, "op": "buy_forecast", "session": session, "payload": buy("1") }))
        .await;
    client
        .send(&json!({ "v": 1, "id": "d".repeat(32), "op": "cancel", "session": session, "payload": { "requestId": id } }))
        .await;
    let mut answers = [
        client.receive().await.unwrap(),
        client.receive().await.unwrap(),
    ];
    answers.sort_by_key(|answer| answer["op"].to_string());
    assert_eq!(answers[0]["error"]["code"], "cancelled");
    assert_eq!(answers[1]["result"]["outcome"], "requested");
    let answer = client
        .ask("cancel", Some(&session), json!({ "requestId": id }))
        .await;
    assert_eq!(answer["result"]["outcome"], "unknown");
}

#[tokio::test]
async fn a_lost_connection_cancels_what_waits() {
    let stage = stage();
    let (mut client, session) = Client::bound(&stage).await;
    client
        .send(&json!({ "v": 1, "id": "e".repeat(32), "op": "buy_forecast", "session": session, "payload": buy("1") }))
        .await;
    drop(client);
    timeout(
        Duration::from_secs(5),
        stage.service.was_cancelled.notified(),
    )
    .await
    .unwrap();
}

#[tokio::test]
async fn a_change_of_the_profile_voids_the_connection_but_not_the_number_of_a_purchase() {
    let stage = stage();
    let (mut client, session) = Client::bound(&stage).await;
    // The generation changes during both calls.
    let answer = client.ask("buy_forecast", Some(&session), buy("5")).await;
    assert_eq!(answer["result"]["operationId"], json!(operation()));
    let answer = client.ask("setup_wallet", Some(&session), json!({})).await;
    assert_eq!(answer["error"]["code"], "unbound");

    stage.service.generation.store(1, Ordering::SeqCst);
    let answer = client
        .ask("open_forecast", Some(&session), json!({ "entry": entry() }))
        .await;
    assert_eq!(answer["error"]["code"], "unbound");
}

#[tokio::test]
async fn one_service_for_one_installation() {
    let stage = stage();
    assert!(matches!(
        stage.endpoint.bind(),
        Err(BindError::AlreadyRunning)
    ));
}

#[cfg(unix)]
mod unix {
    use super::*;
    use std::os::unix::fs::{PermissionsExt, symlink};

    #[tokio::test]
    async fn starts_after_a_crash() {
        let home = tempfile::tempdir().unwrap();
        let endpoint = Endpoint::new(home.path(), &value("one"));
        let run = home.path().join(".youknow/run");
        std::fs::create_dir_all(&run).unwrap();
        for folder in [home.path().join(".youknow"), run] {
            std::fs::set_permissions(folder, PermissionsExt::from_mode(0o700)).unwrap();
        }
        // The standard library leaves the file behind, as a killed process does.
        drop(std::os::unix::net::UnixListener::bind(endpoint.address()).unwrap());
        assert!(endpoint.address().exists());
        assert!(endpoint.bind().is_ok());
    }

    #[tokio::test]
    async fn refuses_a_folder_that_others_can_reach() {
        let home = tempfile::tempdir().unwrap();
        let endpoint = Endpoint::new(home.path(), &value("one"));
        drop(endpoint.bind().unwrap());
        let run = home.path().join(".youknow/run");
        std::fs::set_permissions(&run, PermissionsExt::from_mode(0o755)).unwrap();
        assert!(matches!(endpoint.bind(), Err(BindError::UnsafeFolder(_))));

        std::fs::set_permissions(&run, PermissionsExt::from_mode(0o700)).unwrap();
        std::fs::rename(&run, home.path().join("elsewhere")).unwrap();
        symlink(home.path().join("elsewhere"), &run).unwrap();
        assert!(matches!(endpoint.bind(), Err(BindError::UnsafeFolder(_))));
    }
}
