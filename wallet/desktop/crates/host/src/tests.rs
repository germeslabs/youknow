//! The host against a service played by hand, with real agents on a real socket or pipe.

use crate::{
    agents::listen,
    operations::{Incoming, read, write_request},
    *,
};
use serde_json::{Map, Value, json};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncWriteExt, DuplexStream, ReadHalf, WriteHalf, split},
    time::timeout,
};
use youknow_wallet_ipc::*;

fn vectors(name: &str) -> Vec<(String, Value)> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../tests/vectors/host-v1.json"
    );
    let all: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let list = all[name].as_array().unwrap();
    assert!(!list.is_empty());
    list.iter()
        .map(|one| {
            let name = one["name"].as_str().unwrap().to_owned();
            (name, one["message"].clone())
        })
        .collect()
}
fn binding() -> Binding {
    Binding::try_from("b1".repeat(32)).unwrap()
}
fn is_request(message: Value) -> bool {
    matches!(read(message, &binding()), Some(Incoming::Request { .. }))
}

#[test]
fn takes_from_the_service_what_typescript_sends() {
    for (name, message) in vectors("requestsToHost") {
        assert!(is_request(message), "{name}");
    }
    for (name, message) in vectors("invalidRequestsToHost") {
        // The host only passes these on. `crates/approval` refuses them.
        let is_for_approvals = message["op"] == "request_approval";
        assert_eq!(is_request(message), is_for_approvals, "{name}");
    }
    let (_, mut message) = vectors("requestsToHost").remove(0);
    message["binding"] = json!("a0".repeat(32));
    assert!(!is_request(message));
}

#[test]
fn asks_the_service_what_typescript_takes() {
    for (name, message) in vectors("requestsToService") {
        let body = json!({ "op": message["op"], "payload": message["payload"] });
        let request: ServiceRequest = serde_json::from_value(body).unwrap();
        let id = serde_json::from_value(message["id"].clone()).unwrap();
        assert_eq!(write_request(&id, &binding(), &request), message, "{name}");
    }
    for (name, message) in vectors("invalidRequestsToService") {
        let body = json!({ "op": message["op"], "payload": message["payload"] });
        assert!(
            serde_json::from_value::<ServiceRequest>(body).is_err(),
            "{name}"
        );
    }
}

/// Everything that the service has asked for, in order.
#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<String>>>);
impl Log {
    fn add(&self, text: impl Into<String>) {
        self.0.lock().unwrap().push(text.into());
    }
    fn take(&self) -> Vec<String> {
        std::mem::take(&mut self.0.lock().unwrap())
    }
}
impl Window for Log {
    fn publish(&self, view: Map<String, Value>) -> Result<(), ErrorCode> {
        self.add(format!("view {}", view["at"]));
        Ok(())
    }
    fn show(&self, view: WindowView) {
        self.add(format!("show {view:?}"));
    }
    fn service_lost(&self) {
        self.add("lost");
    }
}
struct Codex;
impl Platform for Codex {
    fn identify(&self, peer: &Peer) -> Result<Option<Client>, ErrorCode> {
        // The test itself is the agent.
        if cfg!(target_os = "linux") {
            assert_eq!(peer.process_id, Some(std::process::id()));
            assert_eq!(peer.executable, std::env::current_exe().ok());
        }
        Ok(Some(Client::Codex))
    }
    fn readiness(&self, client: Option<Client>) -> Readiness {
        assert_eq!(client, Some(Client::Codex));
        Readiness::Wallet
    }
}
impl Approvals for Log {
    fn request(&self, request: Value) -> Reply<'_, u64> {
        self.add(format!("approve {}", request["requestId"]));
        Box::pin(async { Ok(1_800_000_060) })
    }
    fn withdraw(&self, scope: Scope) {
        self.add(match scope {
            Scope::Connection { .. } => "withdraw connection",
            Scope::All {} => "withdraw all",
            Scope::Profile { .. } => "withdraw profile",
            _ => "withdraw",
        });
    }
}
/// Generation 2 is active.
struct Stored {
    log: Log,
    installation_id: Name,
}
impl Credentials for Stored {
    fn state<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, CredentialState> {
        let active = StoredProfile {
            profile: ProfileKey {
                installation_id: self.installation_id.clone(),
                profile_id: profile_id.clone(),
                generation: 2.try_into().unwrap(),
            },
            address: Address::try_from(format!("0x{}", "b1".repeat(20))).unwrap(),
        };
        Box::pin(async {
            Ok(CredentialState {
                active: Some(active),
                ..CredentialState::default()
            })
        })
    }
    fn import<'a>(&'a self, _: &'a Name) -> Reply<'a, ProfileKey> {
        Box::pin(async { Err(ErrorCode::Cancelled) })
    }
    fn commit<'a>(&'a self, _: &'a ProfileKey, _: &'a Address) -> Reply<'a, ()> {
        self.log.add("commit");
        Box::pin(async { Ok(()) })
    }
    fn erase<'a>(&'a self, _: &'a ProfileKey) -> Reply<'a, ()> {
        self.log.add("erase");
        Box::pin(async { Err(ErrorCode::DeletePending) })
    }
}
impl Cdp for Log {
    fn open(&self, purpose: CdpPurpose) -> Reply<'_, CdpId> {
        self.add(format!(
            "open {}",
            matches!(purpose, CdpPurpose::Sign { .. })
        ));
        Box::pin(async { Ok(CdpId::try_from("cd".repeat(16)).unwrap()) })
    }
    /// Answers with the params of the question.
    fn exchange<'a>(&'a self, _: &'a CdpId, message: Value) -> Reply<'a, Option<Value>> {
        Box::pin(async move { Ok(Some(message["params"]["answer"].clone())) })
    }
    fn close(&self, _: &CdpId) {
        self.add("close");
    }
    fn close_all(&self) {
        self.add("close all");
    }
}

struct Stage {
    log: Log,
    installation: Name,
    endpoint: Endpoint,
    service: Arc<Service>,
    _home: tempfile::TempDir,
}
/// The temporary folder of macOS is so long that the path of a socket in it does not fit.
fn short_home() -> tempfile::TempDir {
    if cfg!(unix) {
        tempfile::tempdir_in("/tmp").unwrap()
    } else {
        tempfile::tempdir().unwrap()
    }
}

fn stage() -> Stage {
    let log = Log::default();
    let installation = Name::random();
    let native = Native {
        window: Box::new(log.clone()),
        platform: Box::new(Codex),
        credentials: Box::new(Stored {
            log: log.clone(),
            installation_id: installation.clone(),
        }),
        registration: Box::new(NoRegistration),
        approvals: Box::new(log.clone()),
        cdp: Box::new(log.clone()),
    };
    let home = short_home();
    let endpoint = Endpoint::new(home.path(), &installation);
    let listener = endpoint.bind().unwrap();
    let service = Arc::new(Service::new(installation.clone(), native));
    let served = Arc::clone(&service);
    tokio::spawn(async move { listen(listener, &served).await });
    Stage {
        log,
        installation,
        endpoint,
        service,
        _home: home,
    }
}

/// The end of the service, played by hand.
struct Played {
    incoming: ReadHalf<DuplexStream>,
    outgoing: WriteHalf<DuplexStream>,
    binding: Value,
}
impl Played {
    async fn start(stage: &Stage) -> Self {
        let (ours, theirs) = tokio::io::duplex(1024 * 1024);
        let service = Arc::clone(&stage.service);
        tokio::spawn(async move {
            let (incoming, outgoing) = split(theirs);
            service.talk(incoming, outgoing).await;
        });
        let (incoming, outgoing) = split(ours);
        let mut played = Self {
            incoming,
            outgoing,
            binding: Value::Null,
        };
        let start = played.receive().await.unwrap();
        assert_eq!(start["op"], "start");
        played.binding = start["binding"].clone();
        played.answer(&start).await;
        while stage.service.channel().is_none() {
            tokio::task::yield_now().await;
        }
        played
    }
    async fn receive(&mut self) -> Option<Value> {
        let read = read_frame(&mut self.incoming, MAX_HOST_FRAME);
        timeout(Duration::from_secs(5), read).await.unwrap().ok()
    }
    async fn send(&mut self, message: &Value) {
        let frame = encode_frame(message, MAX_HOST_FRAME).unwrap();
        self.outgoing.write_all(&frame).await.unwrap();
    }
    async fn answer(&mut self, request: &Value) {
        let answer = json!({
            "v": 1, "id": request["id"], "binding": self.binding, "op": request["op"], "ok": true, "result": {},
        });
        self.send(&answer).await;
    }
    /// The next request, already answered.
    async fn hear(&mut self, op: &str) -> Value {
        let request = self.receive().await.unwrap();
        assert_eq!(request["op"], op);
        self.answer(&request).await;
        request["payload"].clone()
    }
    async fn ask(&mut self, op: &str, payload: Value) -> Value {
        let id = RequestId::random();
        let request =
            json!({ "v": 1, "id": id, "binding": self.binding, "op": op, "payload": payload });
        self.send(&request).await;
        let answer = self.receive().await.unwrap();
        assert_eq!((&answer["id"], &answer["op"]), (&json!(id), &json!(op)));
        if answer["ok"] == true {
            answer["result"].clone()
        } else {
            answer["error"]["code"].clone()
        }
    }
}

struct Agent(interprocess::local_socket::tokio::Stream);
impl Agent {
    async fn connect(stage: &Stage) -> Self {
        use interprocess::local_socket::{
            GenericFilePath, ToFsName, tokio::Stream, traits::tokio::Stream as _,
        };
        let name = stage.endpoint.address().to_fs_name::<GenericFilePath>();
        Self(Stream::connect(name.unwrap()).await.unwrap())
    }
    async fn send(&mut self, message: Value) {
        let frame = encode_frame(&message, MAX_AGENT_FRAME).unwrap();
        self.0.write_all(&frame).await.unwrap();
    }
    async fn receive(&mut self) -> Option<Value> {
        let read = read_frame(&mut self.0, MAX_AGENT_FRAME);
        timeout(Duration::from_secs(5), read).await.unwrap().ok()
    }
}

#[tokio::test]
async fn passes_messages_of_an_agent_on_unread() {
    let stage = stage();
    let mut service = Played::start(&stage).await;
    let mut agent = Agent::connect(&stage).await;
    let opened = service.hear("agent_opened").await;
    assert_eq!(opened["client"], "codex");
    let id = &opened["connectionId"];

    agent.send(json!({ "any": "thing" })).await;
    let message = service.hear("agent_message").await;
    assert_eq!(
        message,
        json!({ "connectionId": id, "message": { "any": "thing" } })
    );
    for number in 0..20 {
        let send = json!({ "connectionId": id, "message": { "number": number } });
        assert_eq!(service.ask("agent_send", send).await, json!({}));
    }
    // What was sent before the end still arrives, and in order.
    service
        .ask("agent_close", json!({ "connectionId": id }))
        .await;
    for number in 0..20 {
        assert_eq!(agent.receive().await, Some(json!({ "number": number })));
    }
    assert_eq!(agent.receive().await, None);
    assert_eq!(service.hear("agent_closed").await["connectionId"], *id);
    assert_eq!(stage.log.take(), ["withdraw connection"]);
}

#[tokio::test]
async fn an_agent_that_leaves_loses_its_approvals() {
    let stage = stage();
    let mut service = Played::start(&stage).await;
    let agent = Agent::connect(&stage).await;
    let id = service.hear("agent_opened").await["connectionId"].clone();
    let request = |client: &str, id: &Value| json!({ "requestId": "r", "caller": { "connectionId": id, "client": client } });
    // Only the open connection of this very client may ask, whatever the service says.
    for wrong in [
        request("claude-code", &id),
        request("codex", &json!("another")),
        json!({}),
    ] {
        assert_eq!(
            service.ask("request_approval", wrong.clone()).await,
            "unbound"
        );
        let sign = json!({ "purpose": "sign", "request": wrong });
        assert_eq!(service.ask("open_cdp", sign).await, "unbound");
    }
    assert!(stage.log.take().is_empty());
    let right = request("codex", &id);
    let answer = service.ask("request_approval", right.clone()).await;
    assert_eq!(answer, json!({ "expiresAt": 1_800_000_060 }));
    let readiness = service
        .ask("readiness", json!({ "connectionId": id }))
        .await;
    assert_eq!(readiness, json!({ "mode": "wallet" }));

    drop(agent);
    service.hear("agent_closed").await;
    assert_eq!(stage.log.take(), ["approve \"r\"", "withdraw connection"]);
    assert_eq!(service.ask("request_approval", right).await, "unbound");
    let readiness = service
        .ask("readiness", json!({ "connectionId": id }))
        .await;
    assert_eq!(
        readiness,
        json!({ "mode": "reads_only", "reason": "unproven_isolation" })
    );
}

#[tokio::test]
async fn signs_only_for_the_active_credentials() {
    let stage = stage();
    let mut service = Played::start(&stage).await;
    let _agent = Agent::connect(&stage).await;
    let id = service.hear("agent_opened").await["connectionId"].clone();
    let installation = json!(stage.installation);
    let sign = |installation: &Value, generation: u32| {
        let profile = json!({ "installationId": installation, "profileId": "buyer", "generation": generation });
        let caller = json!({ "connectionId": id, "client": "codex", "profile": profile });
        json!({ "purpose": "sign", "request": { "caller": caller } })
    };
    let refused = service.ask("open_cdp", sign(&installation, 1)).await;
    assert_eq!(refused, "unbound");
    assert_eq!(stage.log.take(), ["withdraw profile"]);
    let refused = service.ask("open_cdp", sign(&json!("another"), 2)).await;
    assert_eq!(refused, "unbound");
    assert!(stage.log.take().is_empty());
    let opened = service.ask("open_cdp", sign(&installation, 2)).await;
    assert_eq!(opened, json!({ "cdpId": "cd".repeat(16) }));
    assert_eq!(stage.log.take(), ["open true"]);
}

/// Also when it fails: a part of the old credentials can be gone then.
#[tokio::test]
async fn a_change_of_the_credentials_ends_their_approvals() {
    let stage = stage();
    let mut service = Played::start(&stage).await;
    let profile =
        json!({ "installationId": stage.installation, "profileId": "buyer", "generation": 2 });
    let address = format!("0x{}", "b1".repeat(20));
    let commit = json!({ "profile": profile, "address": address });
    assert_eq!(service.ask("commit_credentials", commit).await, json!({}));
    let done = ["withdraw profile", "commit", "withdraw profile"];
    assert_eq!(stage.log.take(), done);
    let erase = json!({ "profile": profile });
    assert_eq!(
        service.ask("erase_credentials", erase).await,
        "delete_pending"
    );
    let done = ["withdraw profile", "erase", "withdraw profile"];
    assert_eq!(stage.log.take(), done);
}

#[tokio::test]
async fn shows_what_the_service_says_in_order() {
    let stage = stage();
    let mut service = Played::start(&stage).await;
    for at in 0..3 {
        service
            .ask("publish_view", json!({ "view": { "at": at } }))
            .await;
    }
    service.ask("show_window", json!({ "view": "setup" })).await;
    assert_eq!(
        stage.log.take(),
        ["view 0", "view 1", "view 2", "show Setup"]
    );
}

#[tokio::test]
async fn a_credential_in_an_answer_of_the_cli_stays_here() {
    let stage = stage();
    let mut service = Played::start(&stage).await;
    let id = "cd".repeat(16);
    let exchange = |answer: Value| {
        let message =
            json!({ "jsonrpc": "2.0", "id": 1, "method": "m", "params": { "answer": answer } });
        json!({ "cdpId": id, "message": message })
    };
    let fine = json!({ "jsonrpc": "2.0", "id": 1, "result": {} });
    let answer = service.ask("cdp_exchange", exchange(fine.clone())).await;
    assert_eq!(answer, json!({ "message": fine }));
    assert!(stage.log.take().is_empty());
    let answer = service
        .ask("cdp_exchange", exchange(json!("no message")))
        .await;
    assert_eq!(answer, "provider_unavailable");
    assert_eq!(stage.log.take(), ["close"]);
}

#[tokio::test]
async fn the_end_of_the_service_ends_everything_and_the_next_one_works() {
    let stage = stage();
    let mut service = Played::start(&stage).await;
    let old = service.binding.clone();
    let mut agent = Agent::connect(&stage).await;
    service.hear("agent_opened").await;
    drop(service);
    assert_eq!(agent.receive().await, None);

    // An agent that comes meanwhile waits for the next one.
    let _agent = Agent::connect(&stage).await;
    let nobody = stage.service.ask(ServiceRequest::Stop {}).await;
    assert_eq!(nobody.unwrap_err().code, ErrorCode::ServiceUnavailable);
    let seen = stage.log.take();
    for expected in ["withdraw all", "close all", "lost"] {
        assert!(seen.iter().any(|one| one == expected), "{seen:?}");
    }

    let mut next = Played::start(&stage).await;
    assert_ne!(next.binding, old);
    next.hear("agent_opened").await;
}

#[tokio::test]
async fn ends_a_service_that_does_not_keep_to_the_protocol() {
    let request = |op: &str, payload: Value| json!({ "v": 1, "id": "0a".repeat(16), "op": op, "payload": payload });
    for (message, is_bound) in [
        (request("show_window", json!({ "view": "setup" })), false),
        (request("read_secret", json!({})), true),
        (
            json!({ "v": 1, "id": "0a".repeat(16), "op": "stop", "ok": true, "result": {} }),
            true,
        ),
    ] {
        let stage = stage();
        let mut service = Played::start(&stage).await;
        let mut message = message;
        message["binding"] = if is_bound {
            service.binding.clone()
        } else {
            json!("a0".repeat(32))
        };
        service.send(&message).await;
        assert_eq!(service.receive().await, None, "{message}");
        assert!(stage.log.take().iter().all(|one| !one.starts_with("show")));
    }
}

#[tokio::test]
async fn the_owner_ends_the_approvals_although_the_service_hangs() {
    let window_action = |action: &str| {
        let payload =
            json!({ "profileId": "buyer", "generation": 2, "action": { "kind": action } });
        json!({ "op": "window_action", "payload": payload })
    };
    let locked = json!({ "profileId": "buyer", "reason": "locked" });
    let requests = [
        (json!({ "op": "invalidate", "payload": locked }), true),
        (window_action("disconnect"), true),
        (window_action("delete"), true),
        (window_action("reconnect"), false),
    ];
    for (request, is_withdrawn) in requests {
        let stage = stage();
        let mut service = Played::start(&stage).await;
        let host = Arc::clone(&stage.service);
        let sent = serde_json::from_value(request.clone()).unwrap();
        let asked = tokio::spawn(async move { host.ask(sent).await });
        // The service has the request and never answers.
        assert!(service.receive().await.is_some());
        let withdrawn = stage.log.take().contains(&"withdraw profile".to_owned());
        assert_eq!(withdrawn, is_withdrawn, "{request}");
        asked.abort();
    }
}
