use std::collections::HashMap;
use std::time::Duration;

use nix::time::{ClockId, clock_gettime};
use thiserror::Error;
use zbus::{Connection, Proxy, Variant};

use crate::host::{Host, checked_desktop};

/// `polkit/markets.youknow.wallet.policy` defines it.
const ACTION: &str = "markets.youknow.wallet.verify-owner";
/// How long the answer of the owner stays good.
const LIFETIME: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum PresenceError {
    /// `consent_declined`
    #[error("the owner did not confirm")]
    Declined,
    /// `consent_expired`
    #[error("the owner did not answer in time")]
    Expired,
    /// `isolation_unverified`
    #[error("this computer cannot verify the owner")]
    Unavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("the confirmation belongs to another request or is too old")]
pub struct StalePresence;

/// The owner has just entered the password for one request. It cannot be copied, and using it takes it away. It is a
/// condition for a signature, not a permission: see [`crate::Readiness`].
#[derive(Debug)]
pub struct OwnerPresence {
    request: String,
    generation: u64,
    until: Duration,
}

impl OwnerPresence {
    /// Call it right before the signature.
    pub fn use_for(self, request: &str, generation: u64) -> Result<(), StalePresence> {
        let is_good = self.request == request
            && self.generation == generation
            && now().is_some_and(|now| now < self.until);
        if is_good { Ok(()) } else { Err(StalePresence) }
    }
}

impl Host {
    /// Opens the password prompt of the desktop and waits for the answer, at most for `limit`. Drop the future to cancel:
    /// the connection closes, which ends the request. The prompt cannot show the price: polkit accepts such details
    /// only from the administrator. The window of the wallet has to show them next to it.
    pub async fn verify_owner(
        &self,
        request: &str,
        generation: u64,
        limit: Duration,
    ) -> Result<OwnerPresence, PresenceError> {
        tokio::time::timeout(limit, self.ask())
            .await
            .unwrap_or(Err(PresenceError::Expired))?;
        let now = now().ok_or(PresenceError::Unavailable)?;
        Ok(OwnerPresence {
            request: request.into(),
            generation,
            until: now + LIFETIME,
        })
    }

    async fn ask(&self) -> Result<(), PresenceError> {
        let unavailable = |_| PresenceError::Unavailable;
        let bus = self.connect().await.map_err(unavailable)?;
        let desktop = checked_desktop(&bus)
            .await
            .map_err(|_| PresenceError::Unavailable)?;
        // Without a prompt the answer has to be "ask the owner". A yes here comes from a rule of the administrator or from
        // an earlier answer, so nobody would have to be at the computer.
        match authorize(&bus, false).await {
            Ok(Answer::HasToAsk) => {}
            _ => return Err(PresenceError::Unavailable),
        }
        match authorize(&bus, true).await.map_err(unavailable)? {
            Answer::Yes => {}
            Answer::No => return Err(PresenceError::Declined),
            // Nobody can show the prompt.
            Answer::HasToAsk => return Err(PresenceError::Unavailable),
        }
        // A new desktop may also be unlocked. The prompt belongs to the original one.
        let current = checked_desktop(&bus)
            .await
            .map_err(|_| PresenceError::Unavailable)?;
        if current != desktop {
            return Err(PresenceError::Unavailable);
        }
        Ok(())
    }
}

enum Answer {
    Yes,
    No,
    HasToAsk,
}

async fn authorize(bus: &Connection, may_prompt: bool) -> zbus::Result<Answer> {
    let authority = Proxy::new(
        bus,
        "org.freedesktop.PolicyKit1",
        "/org/freedesktop/PolicyKit1/Authority",
        "org.freedesktop.PolicyKit1.Authority",
    )
    .await?;
    let name = bus.unique_name().ok_or(zbus::Error::InvalidReply)?.as_str();
    let subject = (
        "system-bus-name",
        HashMap::from([("name", Variant::from(name))]),
    );
    let details = HashMap::<&str, &str>::new();
    let (is_authorized, is_challenge, details): (bool, bool, HashMap<String, String>) = authority
        .call(
            "CheckAuthorization",
            &(subject, ACTION, details, u32::from(may_prompt), ""),
        )
        .await?;
    Ok(if is_authorized {
        Answer::Yes
    } else if is_challenge && !details.contains_key("polkit.dismissed") {
        Answer::HasToAsk
    } else {
        Answer::No
    })
}

/// Also runs while the computer sleeps, and nobody can set it.
fn now() -> Option<Duration> {
    clock_gettime(ClockId::CLOCK_BOOTTIME)
        .ok()
        .map(Duration::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn presence(until: Duration) -> OwnerPresence {
        OwnerPresence {
            request: "one".into(),
            generation: 3,
            until,
        }
    }

    #[test]
    fn is_good_for_one_request_of_one_generation_until_its_end() {
        let later = now().unwrap() + LIFETIME;
        assert_eq!(presence(later).use_for("one", 3), Ok(()));
        assert_eq!(presence(later).use_for("two", 3), Err(StalePresence));
        assert_eq!(presence(later).use_for("one", 4), Err(StalePresence));
        assert_eq!(
            presence(now().unwrap()).use_for("one", 3),
            Err(StalePresence)
        );
    }
}
