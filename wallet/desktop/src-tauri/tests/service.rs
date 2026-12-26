//! The service without a window: what an agent gets, and what the page may ask for.

use std::sync::{Arc, Mutex};
use tokio_util::sync::CancellationToken;
use youknow_wallet_desktop::*;
use youknow_wallet_ipc::*;

#[derive(Default)]
struct Seen {
    shown: u32,
    views: Vec<View>,
    prompts: Vec<String>,
}
#[derive(Clone, Default)]
struct Desk(Arc<Mutex<Seen>>);
impl Window for Desk {
    fn show(&self) {
        self.0.lock().unwrap().shown += 1;
    }
    fn update(&self, view: &View) {
        self.0.lock().unwrap().views.push(view.clone());
    }
}
impl Prompts for Desk {
    fn choose_credentials(&self, generation: u32) -> Outcome {
        self.note(format!("choose {generation}"))
    }
    fn review(&self, request: &PendingRequest, generation: u32) -> Outcome {
        self.note(format!("review {} {generation}", request.id().as_str()))
    }
}
impl Desk {
    fn note(&self, text: String) -> Outcome {
        self.0.lock().unwrap().prompts.push(text);
        Outcome::Started
    }
}

/// Knows the clients by the process id, as a real check would by the program.
struct FakePlatform;
impl Platform for FakePlatform {
    fn identify(&self, peer: &PeerEvidence) -> Result<Option<Client>, ErrorCode> {
        match peer.process_id {
            Some(1) => Ok(Some(Client::Codex)),
            Some(2) => Ok(Some(Client::ClaudeCode)),
            _ => Err(ErrorCode::Unbound),
        }
    }
}

fn fixture(name: &str) -> View {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/views.json");
    let views: serde_json::Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    serde_json::from_value(views[name].clone()).unwrap()
}

struct Stage {
    desk: Desk,
    service: Arc<Service>,
    guard: ProfileGuard,
    settings: Settings,
}
fn stage(view: View) -> Stage {
    let desk = Desk::default();
    let service = Arc::new(Service::new(
        view,
        Box::new(desk.clone()),
        Box::new(desk.clone()),
    ));
    let home = tempfile::tempdir().unwrap();
    let settings = Settings::load(home.path()).unwrap();
    let guard = ProfileGuard {
        settings: settings.clone(),
        platform: Box::new(FakePlatform),
        service: Arc::clone(&service),
    };
    Stage {
        desk,
        service,
        guard,
        settings,
    }
}
impl Stage {
    async fn let_in(&self, process: u32, installation: &Name) -> Result<Caller, ErrorCode> {
        let peer = PeerEvidence {
            process_id: Some(process),
            executable: None,
        };
        let hello = Hello {
            installation_id: installation.clone(),
            profile_id: self.settings.profile_id.clone(),
        };
        let caller = self.guard.verify_peer(&peer, &hello).await;
        caller.map_err(|error| error.code)
    }
    async fn agent(&self, process: u32) -> Caller {
        let id = &self.settings.installation_id;
        self.let_in(process, id).await.ok().unwrap()
    }
    async fn setup(&self, caller: &Caller) -> ProfileState {
        let answer = self.service.setup_wallet(caller, CancellationToken::new());
        answer.await.unwrap().state
    }
}

#[test]
fn both_sides_know_the_same_views() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/views.json");
    let views: serde_json::Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    for (name, view) in views.as_object().unwrap() {
        let read: View = serde_json::from_value(view.clone()).unwrap();
        assert_eq!(&serde_json::to_value(read).unwrap(), view, "{name}");
    }
}

#[tokio::test]
async fn two_clients_open_the_same_window() {
    let stage = stage(View::unconfigured(0));
    let (codex, claude) = (stage.agent(1).await, stage.agent(2).await);
    for caller in [&codex, &codex, &claude] {
        assert_eq!(stage.setup(caller).await, ProfileState::Unconfigured);
    }
    let seen = stage.desk.0.lock().unwrap();
    assert_eq!(seen.shown, 3);
    let asked: Vec<_> = seen.views.iter().map(|view| view.setup_asked_by).collect();
    let by = |client| {
        Some(Asker {
            client: Some(client),
        })
    };
    // The page hears only of a change.
    assert_eq!(asked, [by(Client::Codex), by(Client::ClaudeCode)]);
    assert!(seen.views.is_sorted_by_key(|view| view.revision));
}

#[tokio::test]
async fn keeps_out_an_unrelated_process_and_another_installation() {
    let stage = stage(View::unconfigured(0));
    let own = stage.settings.installation_id.clone();
    assert_eq!(stage.let_in(3, &own).await.err(), Some(ErrorCode::Unbound));
    let other = Name::random();
    assert_eq!(
        stage.let_in(1, &other).await.err(),
        Some(ErrorCode::Unbound)
    );
    assert_eq!(stage.desk.0.lock().unwrap().shown, 0);
}

#[tokio::test]
async fn money_stays_off_in_every_state() {
    for (name, code) in [
        ("unconfigured", ErrorCode::WalletNotConfigured),
        ("importing", ErrorCode::WalletNotConfigured),
        ("ready", ErrorCode::IsolationUnverified),
        ("blocked", ErrorCode::IsolationUnverified),
        ("disabled", ErrorCode::WalletDisabled),
        ("delete-pending", ErrorCode::DeletePending),
    ] {
        let stage = stage(fixture(name));
        let caller = stage.agent(1).await;
        let entry = Reference::try_from(format!("84532/0x{}/7", "0a".repeat(20))).unwrap();
        let buy = BuyForecast {
            entry: entry.clone(),
            max_price: PositiveUsdc::try_from("1".to_owned()).unwrap(),
        };
        let cancel = CancellationToken::new;
        let bought = stage.service.buy_forecast(&caller, buy, cancel()).await;
        assert_eq!(bought.unwrap_err().code, code, "{name}");
        let opened = stage
            .service
            .open_forecast(&caller, OpenForecast { entry }, cancel())
            .await;
        assert_eq!(opened.unwrap_err().code, code, "{name}");
        let wallet = stage.service.get_wallet(&caller, cancel()).await.unwrap();
        assert!(!wallet.can_buy, "{name}");
    }
}

#[test]
fn a_button_works_only_for_what_the_page_shows() {
    let stage = stage(fixture("consent-pay"));
    let id = |text: &str| RequestId::try_from(text.repeat(16)).unwrap();
    assert_eq!(stage.service.request_review(1, &id("0b")), Outcome::Stale);
    assert_eq!(stage.service.request_review(0, &id("0a")), Outcome::Stale);
    // This profile is connected already.
    assert_eq!(stage.service.request_import(1), Outcome::Stale);
    assert!(stage.desk.0.lock().unwrap().prompts.is_empty());

    assert_eq!(stage.service.request_review(1, &id("0a")), Outcome::Started);
    let expected = format!("review {} 1", "0a".repeat(16));
    assert_eq!(stage.desk.0.lock().unwrap().prompts, [expected]);
}

#[tokio::test]
async fn a_new_profile_voids_requests_and_agents() {
    let stage = stage(fixture("consent-pay"));
    let caller = stage.agent(1).await;
    assert!(stage.service.is_current(&caller));
    stage
        .service
        .replace_profile(|view| view.state = ProfileState::Unconfigured);

    assert!(!stage.service.is_current(&caller));
    assert!(stage.service.is_current(&stage.agent(1).await));
    let view = stage.service.view();
    assert_eq!((view.generation, view.request), (2, None));
    let old = RequestId::try_from("0a".repeat(16)).unwrap();
    assert_eq!(stage.service.request_review(1, &old), Outcome::Stale);
    assert_eq!(stage.service.request_import(1), Outcome::Stale);
    assert_eq!(stage.service.request_import(2), Outcome::Started);
}
