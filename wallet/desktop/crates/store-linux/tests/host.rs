//! The session and the owner against stand-ins of logind and polkit. Needs `dbus-daemon`.
#![cfg(target_os = "linux")]

mod support;

use std::collections::HashMap;
use std::future::pending;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use support::Bus;
use youknow_wallet_store_linux::{
    Host, OwnerPresence, PeerSession, PresenceError, Readiness, ReadsOnlyReason, SessionProblem,
    StalePresence,
};
use zbus::{Connection, ObjectPath, OwnedObjectPath, OwnedVariant, connection::Builder, fdo};

const DESKTOP: &str = "/org/freedesktop/login1/session/_32";
const OTHER_DESKTOP: &str = "/org/freedesktop/login1/session/_33";
const SSH: &str = "/org/freedesktop/login1/session/_35";
const SOON: Duration = Duration::from_millis(300);

fn path(text: &'static str) -> OwnedObjectPath {
    ObjectPath::from_static_str(text).unwrap().into()
}

struct Manager;

#[zbus::interface(name = "org.freedesktop.login1.Manager")]
impl Manager {
    fn get_user(&self, _user: u32) -> OwnedObjectPath {
        path("/org/freedesktop/login1/user/_1000")
    }
    #[zbus(name = "GetSessionByPID")]
    fn get_session_by_pid(&self, process: u32) -> fdo::Result<OwnedObjectPath> {
        match process {
            2 => Ok(path(DESKTOP)),
            5 => Ok(path(SSH)),
            _ => Err(fdo::Error::Failed("no session".into())),
        }
    }
}

#[derive(Clone, Default)]
struct User {
    switched: Arc<Mutex<bool>>,
}

#[zbus::interface(name = "org.freedesktop.login1.User")]
impl User {
    #[zbus(property)]
    fn display(&self) -> (String, OwnedObjectPath) {
        if *self.switched.lock().unwrap() {
            ("3".into(), path(OTHER_DESKTOP))
        } else {
            ("2".into(), path(DESKTOP))
        }
    }
}

#[derive(Clone)]
struct Session {
    class: &'static str,
    kind: &'static str,
    is_remote: bool,
    is_active: bool,
    is_locked: Arc<Mutex<bool>>,
}

impl Default for Session {
    fn default() -> Self {
        Self {
            class: "user",
            kind: "wayland",
            is_remote: false,
            is_active: true,
            is_locked: Arc::default(),
        }
    }
}

#[zbus::interface(name = "org.freedesktop.login1.Session")]
impl Session {
    #[zbus(property)]
    fn class(&self) -> &str {
        self.class
    }
    #[zbus(property, name = "Type")]
    fn kind(&self) -> &str {
        self.kind
    }
    #[zbus(property)]
    fn remote(&self) -> bool {
        self.is_remote
    }
    #[zbus(property)]
    fn active(&self) -> bool {
        self.is_active
    }
    #[zbus(property)]
    fn locked_hint(&self) -> bool {
        *self.is_locked.lock().unwrap()
    }
}

type Reply = (bool, bool, HashMap<String, String>);

fn reply(is_authorized: bool, is_challenge: bool) -> Reply {
    (is_authorized, is_challenge, HashMap::new())
}

fn dismissed() -> Reply {
    let details = HashMap::from([("polkit.dismissed".into(), "true".into())]);
    (false, true, details)
}

struct Authority {
    switches: Option<User>,
    without_prompt: Reply,
    /// `None` when the owner does not answer.
    with_prompt: Option<Reply>,
    locks: Option<Arc<Mutex<bool>>>,
    prompts: Arc<Mutex<u32>>,
}

#[zbus::interface(name = "org.freedesktop.PolicyKit1.Authority")]
impl Authority {
    async fn check_authorization(
        &self,
        subject: (String, HashMap<String, OwnedVariant>),
        action: String,
        details: HashMap<String, String>,
        flags: u32,
        _cancellation: String,
        #[zbus(header)] header: zbus::message::Header<'_>,
    ) -> Reply {
        let sender = header.sender().unwrap().as_str();
        assert_eq!(subject.0, "system-bus-name");
        assert_eq!(<&str>::try_from(&subject.1["name"]).unwrap(), sender);
        assert_eq!(action, "markets.youknow.wallet.verify-owner");
        assert!(
            details.is_empty(),
            "polkit refuses details of a normal user"
        );
        if flags == 0 {
            return self.without_prompt.clone();
        }
        *self.prompts.lock().unwrap() += 1;
        if let Some(user) = &self.switches {
            *user.switched.lock().unwrap() = true;
        }
        if let Some(is_locked) = &self.locks {
            *is_locked.lock().unwrap() = true;
        }
        match &self.with_prompt {
            Some(reply) => reply.clone(),
            None => pending().await,
        }
    }
}

struct Computer {
    host: Host,
    prompts: Arc<Mutex<u32>>,
    _services: Connection,
    _bus: Bus,
}

impl Computer {
    async fn new(session: Session, authority: Authority) -> Self {
        let bus = Bus::start();
        let prompts = Arc::clone(&authority.prompts);
        let services = Builder::address(bus.address.as_str())
            .serve_at("/org/freedesktop/login1", Manager)
            .serve_at(
                "/org/freedesktop/login1/user/_1000",
                authority.switches.clone().unwrap_or_default(),
            )
            .serve_at(DESKTOP, session)
            .serve_at(OTHER_DESKTOP, Session::default())
            .serve_at("/org/freedesktop/PolicyKit1/Authority", authority)
            .name("org.freedesktop.login1")
            .name("org.freedesktop.PolicyKit1")
            .build()
            .await
            .unwrap();
        Self {
            host: Host::on_bus(bus.address.clone()),
            prompts,
            _services: services,
            _bus: bus,
        }
    }

    async fn verify(&self) -> Result<OwnerPresence, PresenceError> {
        self.host.verify_owner("request", 3, SOON).await
    }

    fn prompts(&self) -> u32 {
        *self.prompts.lock().unwrap()
    }
}

fn polkit(without_prompt: Reply, with_prompt: Option<Reply>) -> Authority {
    Authority {
        without_prompt,
        switches: None,
        with_prompt,
        locks: None,
        prompts: Arc::default(),
    }
}

/// The owner enters the right password.
fn confirms() -> Authority {
    polkit(reply(false, true), Some(reply(true, false)))
}

#[tokio::test]
async fn the_owner_confirms_one_request() {
    let computer = Computer::new(Session::default(), confirms()).await;
    let presence = computer.verify().await.unwrap();
    assert_eq!(presence.use_for("request", 3), Ok(()));
    let presence = computer.verify().await.unwrap();
    assert_eq!(presence.use_for("request", 4), Err(StalePresence));
    assert_eq!(computer.prompts(), 2, "an earlier answer is not reused");
}

#[tokio::test]
async fn an_answer_without_a_prompt_does_not_count() {
    let authority = polkit(reply(true, false), Some(reply(true, false)));
    let computer = Computer::new(Session::default(), authority).await;
    assert_eq!(
        computer.verify().await.unwrap_err(),
        PresenceError::Unavailable
    );
    assert_eq!(computer.prompts(), 0);
}

#[tokio::test]
async fn refusals_are_told_apart() {
    for (without_prompt, with_prompt, expected) in [
        (
            reply(false, true),
            Some(reply(false, false)),
            PresenceError::Declined,
        ),
        (
            reply(false, true),
            Some(dismissed()),
            PresenceError::Declined,
        ),
        (reply(false, true), None, PresenceError::Expired),
        // No program shows the prompt.
        (
            reply(false, true),
            Some(reply(false, true)),
            PresenceError::Unavailable,
        ),
        // The rules forbid it, or the action is not installed.
        (
            reply(false, false),
            Some(reply(true, false)),
            PresenceError::Unavailable,
        ),
    ] {
        let computer = Computer::new(Session::default(), polkit(without_prompt, with_prompt)).await;
        assert_eq!(computer.verify().await.unwrap_err(), expected);
    }
}

#[tokio::test]
async fn only_an_open_desktop_in_front_counts() {
    use SessionProblem::*;
    let good = Session::default;
    for (session, expected) in [
        (
            Session {
                kind: "tty",
                ..good()
            },
            NoDesktop,
        ),
        (
            Session {
                kind: "x11",
                ..good()
            },
            NoDesktop,
        ),
        (
            Session {
                class: "greeter",
                ..good()
            },
            NoDesktop,
        ),
        (
            Session {
                is_remote: true,
                ..good()
            },
            Remote,
        ),
        (
            Session {
                is_active: false,
                ..good()
            },
            NotInFront,
        ),
        (
            Session {
                is_locked: Arc::new(Mutex::new(true)),
                ..good()
            },
            NotInFront,
        ),
    ] {
        let computer = Computer::new(session, confirms()).await;
        assert_eq!(computer.host.check_session().await, Err(expected));
        assert_eq!(
            computer.host.readiness().await,
            Readiness::ReadsOnly(ReadsOnlyReason::UnsupportedMode)
        );
        assert_eq!(
            computer.verify().await.unwrap_err(),
            PresenceError::Unavailable
        );
        assert_eq!(computer.prompts(), 0);
    }
}

#[tokio::test]
async fn a_lock_during_the_prompt_voids_the_answer() {
    let session = Session::default();
    let authority = Authority {
        locks: Some(Arc::clone(&session.is_locked)),
        ..confirms()
    };
    let computer = Computer::new(session, authority).await;
    assert_eq!(
        computer.verify().await.unwrap_err(),
        PresenceError::Unavailable
    );
    assert_eq!(computer.prompts(), 1);
}

#[tokio::test]
async fn a_different_open_desktop_cannot_finish_the_prompt() {
    let authority = Authority {
        switches: Some(User::default()),
        ..confirms()
    };
    let computer = Computer::new(Session::default(), authority).await;
    assert_eq!(
        computer.verify().await.unwrap_err(),
        PresenceError::Unavailable
    );
    assert_eq!(computer.prompts(), 1);
    assert_eq!(computer.host.check_session().await, Ok(()));
}

#[tokio::test]
async fn the_best_desktop_allows_only_reads() {
    let computer = Computer::new(Session::default(), confirms()).await;
    assert_eq!(computer.host.check_session().await, Ok(()));
    assert_eq!(
        computer.host.readiness().await,
        Readiness::ReadsOnly(ReadsOnlyReason::UnprovenIsolation)
    );
}

#[tokio::test]
async fn a_process_of_another_session_is_told_apart() {
    let computer = Computer::new(Session::default(), confirms()).await;
    assert_eq!(computer.host.session_of(2).await, PeerSession::Desktop);
    assert_eq!(computer.host.session_of(5).await, PeerSession::Other);
    assert_eq!(computer.host.session_of(9).await, PeerSession::Unknown);
}

#[tokio::test]
async fn a_computer_without_these_services_verifies_nobody() {
    let bus = Bus::start();
    for host in [
        Host::on_bus(bus.address.clone()),
        Host::on_bus("unix:path=/nonexistent".into()),
    ] {
        assert_eq!(host.check_session().await, Err(SessionProblem::NoDesktop));
        assert_eq!(host.session_of(2).await, PeerSession::Unknown);
        let answer = host.verify_owner("request", 3, SOON).await;
        assert_eq!(answer.unwrap_err(), PresenceError::Unavailable);
    }
}
