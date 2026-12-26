use std::collections::HashMap;

use nix::unistd::Uid;
use thiserror::Error;
use zbus::{Connection, OwnedObjectPath, OwnedVariant, Proxy};

const LOGIN: &str = "org.freedesktop.login1";
const MANAGER: &str = "org.freedesktop.login1.Manager";

/// What the system itself says, over the system bus. Programs of the user cannot answer in its place.
pub struct Host {
    bus: String,
}

/// The desktop is not one where the owner could be asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum SessionProblem {
    #[error("there is no Wayland session of this user on this computer")]
    NoDesktop,
    #[error("the session is used from another computer")]
    Remote,
    #[error("the session is locked or another one is in front")]
    NotInFront,
}

/// Where the process at the other end of the channel runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PeerSession {
    Desktop,
    /// For example an SSH login of the same user. Refuse it as `unbound`.
    Other,
    /// Usual for GNOME, which starts programs outside of any session. Not a proof of anything.
    Unknown,
}

/// There is deliberately no value that allows a payment: no environment has passed the tests of W02.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Readiness {
    ReadsOnly(ReadsOnlyReason),
}

/// `unsupported_mode` and `unproven_isolation` of `wallet/src/contracts/service/platform-guard.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadsOnlyReason {
    UnsupportedMode,
    UnprovenIsolation,
}

impl Host {
    /// Takes the fixed address, not the one from `DBUS_SYSTEM_BUS_ADDRESS`: whoever starts the app sets its variables.
    pub fn this_computer() -> Self {
        Self::on_bus("unix:path=/run/dbus/system_bus_socket".into())
    }

    /// Only for tests with a bus of their own.
    #[doc(hidden)]
    pub fn on_bus(bus: String) -> Self {
        Self { bus }
    }

    pub async fn readiness(&self) -> Readiness {
        Readiness::ReadsOnly(match self.check_session().await {
            Ok(()) => ReadsOnlyReason::UnprovenIsolation,
            Err(_) => ReadsOnlyReason::UnsupportedMode,
        })
    }

    /// The owner sits at this computer, and the graphical session is unlocked and in front.
    pub async fn check_session(&self) -> Result<(), SessionProblem> {
        let bus = self
            .connect()
            .await
            .map_err(|_| SessionProblem::NoDesktop)?;
        checked_desktop(&bus).await.map(|_| ())
    }

    pub async fn session_of(&self, process: u32) -> PeerSession {
        let find = async {
            let bus = self.connect().await?;
            let desktop = desktop_session(&bus).await?;
            let manager = Proxy::new(&bus, LOGIN, "/org/freedesktop/login1", MANAGER).await?;
            let session: OwnedObjectPath = manager.call("GetSessionByPID", &process).await?;
            zbus::Result::Ok(session == desktop)
        };
        match find.await {
            Ok(true) => PeerSession::Desktop,
            Ok(false) => PeerSession::Other,
            Err(_) => PeerSession::Unknown,
        }
    }

    pub(crate) async fn connect(&self) -> zbus::Result<Connection> {
        zbus::connection::Builder::address(self.bus.as_str())
            .build()
            .await
    }
}

pub(crate) async fn checked_desktop(bus: &Connection) -> Result<OwnedObjectPath, SessionProblem> {
    let read = async {
        let desktop = desktop_session(bus).await?;
        let session = properties(bus, &desktop, "org.freedesktop.login1.Session").await?;
        let text = |name| {
            session
                .get(name)
                .and_then(|value| <&str>::try_from(value).ok())
        };
        let flag = |name| {
            session
                .get(name)
                .and_then(|value| bool::try_from(value).ok())
        };
        // Under X11 every program of the user sees what the owner types, also into the password prompt.
        let is_desktop = text("Class") == Some("user") && text("Type") == Some("wayland");
        zbus::Result::Ok(if !is_desktop {
            Err(SessionProblem::NoDesktop)
        } else if flag("Remote") != Some(false) {
            Err(SessionProblem::Remote)
        } else if flag("Active") != Some(true) || flag("LockedHint") != Some(false) {
            Err(SessionProblem::NotInFront)
        } else {
            Ok(desktop)
        })
    };
    read.await.unwrap_or(Err(SessionProblem::NoDesktop))
}

/// The graphical session that systemd has chosen for this user.
async fn desktop_session(bus: &Connection) -> zbus::Result<OwnedObjectPath> {
    let manager = Proxy::new(bus, LOGIN, "/org/freedesktop/login1", MANAGER).await?;
    let user: OwnedObjectPath = manager.call("GetUser", &Uid::effective().as_raw()).await?;
    let mut user = properties(bus, &user, "org.freedesktop.login1.User").await?;
    let display = user.remove("Display").ok_or(zbus::Error::InvalidReply)?;
    let (_, session) = <(String, OwnedObjectPath)>::try_from(display)?;
    Ok(session)
}

/// Read in one call, so that they belong to one moment.
async fn properties(
    bus: &Connection,
    object: &OwnedObjectPath,
    interface: &str,
) -> zbus::Result<HashMap<String, OwnedVariant>> {
    let object = Proxy::new(bus, LOGIN, object, "org.freedesktop.DBus.Properties").await?;
    object.call("GetAll", &interface).await
}
