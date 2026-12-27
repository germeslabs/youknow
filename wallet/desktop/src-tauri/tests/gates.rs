//! What the app refuses until W02 has shown that only this app can sign. The parts behind the gates are ready for
//! everything here, so a gate that is taken away makes a test fail.

use serde_json::{Value, from_value, json};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, SystemTime},
};
use youknow_wallet_desktop::{
    ConsentScreen, Decision, Desk, Parts, PendingRequest, Serial, Settings, View, Window,
    consent_desk,
};
use youknow_wallet_host::{
    Approvals, Cdp, CdpId, CdpPurpose, Client, CredentialState, Credentials, NoRegistration,
    ProfileKey, Readiness, Reply, Scope, Unready,
};
use youknow_wallet_ipc::{Address, ErrorCode, Name};

/// Does all that it is asked for and writes it down.
#[derive(Clone, Default)]
struct Willing(Arc<Mutex<Vec<&'static str>>>);
impl Willing {
    fn does<'a, T: Send + 'a>(&self, what: &'static str, answer: T) -> Reply<'a, T> {
        self.0.lock().unwrap().push(what);
        Box::pin(async { Ok(answer) })
    }
}
fn key() -> ProfileKey {
    from_value(json!({ "installationId": "install-1", "profileId": "buyer", "generation": 1 }))
        .unwrap()
}
impl Credentials for Willing {
    fn state<'a>(&'a self, _: &'a Name) -> Reply<'a, CredentialState> {
        self.does("state", CredentialState::default())
    }
    fn import<'a>(&'a self, _: &'a Name) -> Reply<'a, ProfileKey> {
        self.does("import", key())
    }
    fn commit<'a>(&'a self, _: &'a ProfileKey, _: &'a Address) -> Reply<'a, ()> {
        self.does("commit", ())
    }
    fn erase<'a>(&'a self, _: &'a ProfileKey) -> Reply<'a, ()> {
        self.does("erase", ())
    }
}
impl Cdp for Willing {
    fn open(&self, _: CdpPurpose) -> Reply<'_, CdpId> {
        self.does("open", CdpId::random())
    }
    fn exchange<'a>(&'a self, _: &'a CdpId, _: Value) -> Reply<'a, Option<Value>> {
        self.does("exchange", None)
    }
    fn close(&self, _: &CdpId) {}
    fn close_all(&self) {}
}
impl Approvals for Willing {
    fn request(&self, _: Value) -> Reply<'_, u64> {
        self.does("approve", u64::MAX)
    }
    fn withdraw(&self, _: Scope) {}
}
impl Window for Willing {
    fn show(&self) {}
    fn update(&self, _: Option<&View>) {}
}
impl ConsentScreen for Willing {
    fn announce(&self, _: Option<PendingRequest>) {}
    fn open(&self, _: Serial) {}
    fn close(&self, _: Serial) {}
}

fn desk(parts: &Willing) -> Desk {
    let home = tempfile::tempdir().unwrap();
    let settings = Settings::load(home.path()).unwrap();
    let ready = Parts {
        credentials: Box::new(parts.clone()),
        registration: Box::new(NoRegistration),
        approvals: Box::new(parts.clone()),
        cdp: Box::new(parts.clone()),
    };
    Desk::new(settings, Box::new(parts.clone()), ready)
}

#[tokio::test]
async fn no_key_comes_in_and_none_is_used() {
    let parts = Willing::default();
    let desk = desk(&parts);
    let native = desk.service.native();
    let refused = ErrorCode::IsolationUnverified;

    let profile_id = key().profile_id;
    let address = from_value(json!(format!("0x{}", "b1".repeat(20)))).unwrap();
    assert_eq!(native.credentials.import(&profile_id).await, Err(refused));
    let committed = native.credentials.commit(&key(), &address).await;
    assert_eq!(committed, Err(refused));
    for purpose in [
        json!({ "purpose": "read_account", "profile": key() }),
        json!({ "purpose": "sign", "request": {} }),
    ] {
        let opened = native.cdp.open(from_value(purpose).unwrap()).await;
        assert_eq!(opened, Err(refused));
    }
    assert!(parts.0.lock().unwrap().is_empty());
}

#[test]
fn no_client_may_use_money() {
    let desk = desk(&Willing::default());
    for client in [None, Some(Client::Codex), Some(Client::ClaudeCode)] {
        assert_eq!(
            desk.service.native().platform.readiness(client),
            Readiness::ReadsOnly(Unready::UnprovenIsolation)
        );
    }
}

#[cfg(unix)]
#[tokio::test]
async fn no_program_is_taken_for_a_client() {
    // The temporary folder of macOS is so long that the path of a socket in it does not fit.
    let home = tempfile::tempdir_in("/tmp").unwrap();
    let endpoint = youknow_wallet_ipc::Endpoint::new(home.path(), &Name::random());
    let listener = endpoint.bind().unwrap();
    let _agent = std::os::unix::net::UnixStream::connect(endpoint.address()).unwrap();
    let peer = listener.accept().await;
    let desk = desk(&Willing::default());
    assert_eq!(desk.service.native().platform.identify(&peer), Ok(None));
}

/// The desk of `run`, with a request that is valid now.
#[tokio::test]
async fn the_yes_of_the_owner_is_a_refusal() {
    let now = SystemTime::UNIX_EPOCH.elapsed().unwrap().as_secs();
    let vectors: Value =
        serde_json::from_str(include_str!("../../../tests/vectors/approvals.json")).unwrap();
    let mut request = vectors["requests"]["open"].clone();
    request["deadline"] = json!(now + 60);
    request["action"]["expiresAt"] = json!((now + 60).to_string());

    let desk = consent_desk(Box::new(Willing::default()));
    let asking = desk.clone();
    let asked = request.clone();
    let answer = tokio::spawn(async move { asking.request(asked).await });
    while desk.shown(1).is_none() {
        assert!(!answer.is_finished(), "the question was not asked");
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    let deciding = desk.clone();
    tokio::task::spawn_blocking(move || deciding.decide(1, Decision::Approve))
        .await
        .unwrap();
    assert_eq!(answer.await.unwrap(), Err(ErrorCode::IsolationUnverified));
    assert!(desk.permit(&request).is_err());
}
