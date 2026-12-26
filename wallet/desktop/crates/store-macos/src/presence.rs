//! Asks macOS to verify the owner now, for one operation: Touch ID, an Apple Watch or the password of the account.
//!
//! A computer without Touch ID asks for the password. When macOS cannot ask at all, the answer is
//! [`PresenceError::Unverified`] and nothing may be signed.

// LocalAuthentication is an Objective-C framework. Each call says why it is sound.
#![allow(unsafe_code)]

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::{Duration, SystemTime};

use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_foundation::{NSError, NSString};
use objc2_local_authentication::{LAContext, LAError, LAPolicy};
use thiserror::Error;

const MAX_REASON_CHARS: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum PresenceError {
    #[error("the owner declined")]
    Declined,
    #[error("the owner did not answer in time")]
    Expired,
    #[error("the request was cancelled")]
    Cancelled,
    /// Also when the answer belongs to another operation.
    #[error("this computer cannot verify the owner for this operation")]
    Unverified,
}

impl PresenceError {
    /// The code in `wallet/src/contracts/public/errors.ts`.
    pub fn code(self) -> &'static str {
        match self {
            Self::Declined => "consent_declined",
            Self::Expired => "consent_expired",
            Self::Cancelled => "cancelled",
            Self::Unverified => "isolation_unverified",
        }
    }
}

/// What the owner agrees to. An answer for one operation is worth nothing for another.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Operation {
    pub request_id: String,
    /// The generation of the profile. A new import or a disconnect changes it.
    pub generation: u64,
    /// SHA-256 of everything that will be signed.
    pub digest: [u8; 32],
}

/// The owner was at the computer. It is used up by [`Self::confirm`], and only [`OwnerCheck::ask`] makes one.
#[derive(Debug)]
pub struct OwnerPresence {
    operation: Operation,
    verified_at: SystemTime,
    expires_at: SystemTime,
}

impl OwnerPresence {
    /// Call it right before the signature, with the operation as it is then.
    pub fn confirm(self, operation: &Operation) -> Result<(), PresenceError> {
        self.confirm_at(operation, SystemTime::now())
    }

    fn confirm_at(self, operation: &Operation, now: SystemTime) -> Result<(), PresenceError> {
        if self.operation != *operation {
            Err(PresenceError::Unverified)
        } else if now < self.verified_at || now >= self.expires_at {
            // A clock that went back would make the answer live longer.
            Err(PresenceError::Expired)
        } else {
            Ok(())
        }
    }
}

enum Event {
    Answer(Result<(), PresenceError>),
    Cancel,
}

/// Closes the prompt from another thread: the agent cancelled, the profile changed or the wallet was locked.
#[derive(Clone)]
pub struct Canceller(Sender<Event>);

impl Canceller {
    pub fn cancel(&self) {
        // Nobody listens after the answer, and then there is nothing to cancel.
        let _ = self.0.send(Event::Cancel);
    }
}

/// One prompt for one operation.
pub struct OwnerCheck {
    operation: Operation,
    events: Receiver<Event>,
    sender: Sender<Event>,
}

impl OwnerCheck {
    pub fn new(operation: Operation) -> (Self, Canceller) {
        let (sender, events) = channel();
        let canceller = Canceller(sender.clone());
        let check = Self {
            operation,
            events,
            sender,
        };
        (check, canceller)
    }

    /// Shows the prompt and waits. Do not call it on the main thread: the window would stop.
    ///
    /// macOS shows `"YouKnow Wallet" is trying to {reason}`. The reason comes from this program, never from the agent or
    /// the market. The answer is good until `expires_at`, and so is the prompt.
    pub fn ask(self, reason: &str, expires_at: SystemTime) -> Result<OwnerPresence, PresenceError> {
        let is_clear = !reason.trim().is_empty()
            && reason.chars().count() <= MAX_REASON_CHARS
            && !reason.chars().any(char::is_control);
        if !is_clear {
            return Err(PresenceError::Unverified);
        }
        let limit = time_until(expires_at)?;
        // Cancelled before the prompt.
        if self.events.try_recv().is_ok() {
            return Err(PresenceError::Cancelled);
        }

        // Every check has a context of its own, so an earlier success cannot answer for it.
        // SAFETY: no requirements beyond a valid object.
        let context = unsafe { LAContext::new() };
        // SAFETY: as above. Zero is the default, and it says that unlocking the computer with a finger does not count.
        unsafe { context.setTouchIDAuthenticationAllowableReuseDuration(0.0) };
        let policy = LAPolicy::DeviceOwnerAuthentication;
        // SAFETY: as above.
        if unsafe { context.canEvaluatePolicy_error(policy) }.is_err() {
            return Err(PresenceError::Unverified);
        }
        let sender = self.sender.clone();
        let reply = RcBlock::new(move |is_verified: Bool, error: *mut NSError| {
            // SAFETY: macOS gives null or an error that lives until the block returns.
            let error = unsafe { error.as_ref() };
            let answer = match (is_verified.as_bool(), error) {
                (true, None) => Ok(()),
                (_, Some(error)) => Err(refusal(LAError(error.code()))),
                (false, None) => Err(PresenceError::Unverified),
            };
            let _ = sender.send(Event::Answer(answer));
        });
        // SAFETY: the reason is not empty, and the block owns only a `Sender`, which may be used on another thread.
        unsafe {
            context.evaluatePolicy_localizedReason_reply(
                policy,
                &NSString::from_str(reason),
                &reply,
            );
        }
        let event = self.events.recv_timeout(limit);
        // SAFETY: as above. Closes the prompt if it is still open. A later answer has no receiver.
        unsafe { context.invalidate() };
        match event {
            Ok(Event::Answer(answer)) => answer?,
            Ok(Event::Cancel) => return Err(PresenceError::Cancelled),
            Err(RecvTimeoutError::Timeout) => return Err(PresenceError::Expired),
            Err(RecvTimeoutError::Disconnected) => return Err(PresenceError::Unverified),
        }
        let verified_at = SystemTime::now();
        // The computer can sleep while the prompt is open, and the timeout does not count that time.
        time_until(expires_at)?;
        Ok(OwnerPresence {
            operation: self.operation,
            verified_at,
            expires_at,
        })
    }
}

fn time_until(expires_at: SystemTime) -> Result<Duration, PresenceError> {
    expires_at
        .duration_since(SystemTime::now())
        .ok()
        .filter(|left| !left.is_zero())
        .ok_or(PresenceError::Expired)
}

fn refusal(error: LAError) -> PresenceError {
    match error {
        LAError::UserCancel
        | LAError::UserFallback
        | LAError::AuthenticationFailed
        | LAError::BiometryLockout => PresenceError::Declined,
        // The screen was locked, or another program came to the front.
        LAError::SystemCancel | LAError::AppCancel => PresenceError::Cancelled,
        _ => PresenceError::Unverified,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn operation() -> Operation {
        Operation {
            request_id: "request".to_owned(),
            generation: 3,
            digest: [7; 32],
        }
    }

    fn presence(verified_at: SystemTime) -> OwnerPresence {
        OwnerPresence {
            operation: operation(),
            verified_at,
            expires_at: verified_at + Duration::from_secs(60),
        }
    }

    #[test]
    fn an_answer_is_good_for_its_operation_and_time_only() {
        let start = SystemTime::now();
        let second = Duration::from_secs(1);
        let confirm = |operation: &Operation, now| presence(start).confirm_at(operation, now);
        assert_eq!(confirm(&operation(), start), Ok(()));
        assert_eq!(confirm(&operation(), start + 59 * second), Ok(()));
        for now in [start + 60 * second, start - second] {
            assert_eq!(confirm(&operation(), now), Err(PresenceError::Expired));
        }

        let others = [
            Operation {
                request_id: "other".to_owned(),
                ..operation()
            },
            Operation {
                generation: 4,
                ..operation()
            },
            Operation {
                digest: [8; 32],
                ..operation()
            },
        ];
        for other in others {
            assert_eq!(confirm(&other, start), Err(PresenceError::Unverified));
        }
    }

    #[test]
    fn a_request_that_is_over_shows_no_prompt() {
        let soon = SystemTime::now() + Duration::from_secs(60);
        let (check, canceller) = OwnerCheck::new(operation());
        canceller.cancel();
        assert_eq!(
            check.ask("test", soon).unwrap_err(),
            PresenceError::Cancelled
        );

        let ask = |reason: &str, expires_at| {
            let (check, _canceller) = OwnerCheck::new(operation());
            check.ask(reason, expires_at).unwrap_err()
        };
        assert_eq!(ask("test", SystemTime::now()), PresenceError::Expired);
        for reason in ["", " ", "two\nlines", &"a".repeat(MAX_REASON_CHARS + 1)] {
            assert_eq!(ask(reason, soon), PresenceError::Unverified);
        }
    }

    #[test]
    fn no_error_of_macos_is_a_success() {
        assert_eq!(refusal(LAError::UserCancel), PresenceError::Declined);
        assert_eq!(refusal(LAError::SystemCancel), PresenceError::Cancelled);
        for error in [
            LAError::PasscodeNotSet,
            LAError::BiometryNotAvailable,
            LAError::NotInteractive,
            LAError::InvalidContext,
        ] {
            assert_eq!(refusal(error), PresenceError::Unverified);
        }
    }
}
