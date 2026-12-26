//! Asks Windows to verify the owner with Windows Hello: a face, a fingerprint or the PIN of this computer.

// The window handle needs it. The block says why it is sound.
#![allow(unsafe_code)]

use std::thread;
use std::time::{Duration, Instant};

use thiserror::Error;
use windows::Security::Credentials::UI::{
    UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability,
};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
use windows::core::{HSTRING, RuntimeType, factory};
use windows_future::{AsyncStatus, IAsyncOperation};

use crate::session::{self, SessionState};

/// What the owner is asked to confirm. `text` is shown by Windows and comes from the service, never from the agent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OwnerRequest {
    pub request_id: String,
    pub generation: u64,
    pub text: String,
    pub deadline: Instant,
}

/// The owner was verified for one request. There is no `Clone`, and [`Self::allows`] uses it up.
#[must_use]
#[derive(Debug, PartialEq, Eq)]
pub struct OwnerPresence {
    request_id: String,
    generation: u64,
    expires_at: Instant,
}

impl OwnerPresence {
    fn of(request: &OwnerRequest) -> Self {
        Self {
            request_id: request.request_id.clone(),
            generation: request.generation,
            expires_at: request.deadline,
        }
    }

    /// Only for the same request, the same generation of the profile and before the deadline.
    #[must_use]
    pub fn allows(self, request_id: &str, generation: u64, now: Instant) -> bool {
        self.request_id == request_id && self.generation == generation && now < self.expires_at
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum OwnerRefusal {
    #[error("the owner did not confirm")]
    Declined,
    #[error("the owner did not answer in time")]
    Expired,
    #[error("the request was cancelled")]
    Cancelled,
    #[error("the desktop is locked")]
    Locked,
    /// There is no Windows Hello, it is not set up, it is busy or a policy forbids it. There is no weaker way instead.
    #[error("this computer cannot verify the owner")]
    Unsupported,
}

impl OwnerRefusal {
    /// The code in `wallet/src/contracts/public/errors.ts`.
    pub fn code(self) -> &'static str {
        match self {
            Self::Declined => "consent_declined",
            Self::Expired => "consent_expired",
            Self::Cancelled => "cancelled",
            Self::Locked => "wallet_locked",
            Self::Unsupported => "isolation_unverified",
        }
    }
}

/// Shows the dialog of Windows over the window and waits for the owner. An unlocked desktop or an earlier answer does not
/// count. Call it on a thread of its own: it blocks, and the thread of the window has to go on.
///
/// `window` is the handle of a visible window of this process. The function needs Windows 11.
pub fn verify(
    window: isize,
    request: &OwnerRequest,
    is_cancelled: impl Fn() -> bool,
) -> Result<OwnerPresence, OwnerRefusal> {
    let check = || check_request(session::current(), is_cancelled(), request.deadline);
    check()?;
    let unsupported = |_| OwnerRefusal::Unsupported;
    let availability = UserConsentVerifier::CheckAvailabilityAsync().map_err(unsupported)?;
    let availability = wait(&availability, &check)?;
    if availability != UserConsentVerifierAvailability::Available {
        return Err(OwnerRefusal::Unsupported);
    }
    let verifier =
        factory::<UserConsentVerifier, IUserConsentVerifierInterop>().map_err(unsupported)?;
    check()?;
    // SAFETY: Windows checks the handle. A wrong one gives an error.
    let answer: IAsyncOperation<UserConsentVerificationResult> = unsafe {
        verifier.RequestVerificationForWindowAsync(
            HWND(window as *mut _),
            &HSTRING::from(&request.text),
        )
    }
    .map_err(unsupported)?;
    interpret(wait(&answer, &check)?)?;
    Ok(OwnerPresence::of(request))
}

fn check_request(
    state: SessionState,
    cancelled: bool,
    deadline: Instant,
) -> Result<(), OwnerRefusal> {
    if cancelled {
        return Err(OwnerRefusal::Cancelled);
    }
    if Instant::now() >= deadline {
        return Err(OwnerRefusal::Expired);
    }
    match state {
        SessionState::Unlocked => Ok(()),
        SessionState::Locked => Err(OwnerRefusal::Locked),
        SessionState::Unknown => Err(OwnerRefusal::Unsupported),
    }
}

fn interpret(answer: UserConsentVerificationResult) -> Result<(), OwnerRefusal> {
    match answer {
        UserConsentVerificationResult::Verified => Ok(()),
        UserConsentVerificationResult::Canceled
        | UserConsentVerificationResult::RetriesExhausted => Err(OwnerRefusal::Declined),
        _ => Err(OwnerRefusal::Unsupported),
    }
}

/// Cancel on the first observed lock, timeout or cancellation, even if the desktop later unlocks.
fn wait<T: RuntimeType + 'static>(
    operation: &IAsyncOperation<T>,
    check: &impl Fn() -> Result<(), OwnerRefusal>,
) -> Result<T, OwnerRefusal> {
    loop {
        if let Err(refusal) = check() {
            let _ = operation.Cancel();
            return Err(refusal);
        }
        match operation.Status() {
            Ok(AsyncStatus::Started) => thread::sleep(Duration::from_millis(50)),
            Ok(AsyncStatus::Completed) => {
                let answer = operation
                    .GetResults()
                    .map_err(|_| OwnerRefusal::Unsupported)?;
                // A cancellation or lock may have arrived together with the answer.
                check()?;
                return Ok(answer);
            }
            _ => return Err(OwnerRefusal::Unsupported),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> OwnerRequest {
        OwnerRequest {
            request_id: "one".to_owned(),
            generation: 4,
            text: "Pay 10 test USDC".to_owned(),
            deadline: Instant::now() + Duration::from_secs(60),
        }
    }

    #[test]
    fn a_presence_fits_one_request_of_one_generation_until_the_deadline() {
        let request = request();
        let now = Instant::now();
        let presence = || OwnerPresence::of(&request);
        assert!(presence().allows("one", 4, now));
        assert!(!presence().allows("two", 4, now));
        assert!(
            !presence().allows("one", 5, now),
            "the profile was imported again"
        );
        assert!(!presence().allows("one", 4, request.deadline));
    }

    #[test]
    fn a_completed_answer_cannot_override_a_late_refusal() {
        use SessionState::{Locked, Unknown, Unlocked};
        use std::cell::Cell;

        let deadline = request().deadline;
        for (state, cancelled, end, refusal) in [
            (Unlocked, true, deadline, OwnerRefusal::Cancelled),
            (Locked, false, deadline, OwnerRefusal::Locked),
            (Unknown, false, deadline, OwnerRefusal::Unsupported),
            (Unlocked, false, Instant::now(), OwnerRefusal::Expired),
        ] {
            let first = Cell::new(true);
            let answer = IAsyncOperation::ready(Ok(UserConsentVerificationResult::Verified));
            let result = wait(&answer, &|| {
                if first.replace(false) {
                    Ok(())
                } else {
                    check_request(state, cancelled, end)
                }
            });
            assert_eq!(result, Err(refusal));
        }
    }

    #[test]
    fn only_verified_is_a_yes() {
        use UserConsentVerificationResult as Answer;
        assert_eq!(interpret(Answer::Verified), Ok(()));
        for answer in [Answer::Canceled, Answer::RetriesExhausted] {
            assert_eq!(interpret(answer), Err(OwnerRefusal::Declined));
        }
        for answer in [
            Answer::DeviceNotPresent,
            Answer::NotConfiguredForUser,
            Answer::DisabledByPolicy,
            Answer::DeviceBusy,
            UserConsentVerificationResult(99),
        ] {
            assert_eq!(interpret(answer), Err(OwnerRefusal::Unsupported));
        }
    }

    /// A build server has no Windows Hello and no window. On a computer with both, this stays a refusal.
    #[test]
    fn without_a_window_nobody_is_verified() {
        let result = verify(0, &request(), || true);
        assert!(result.is_err(), "{result:?}");
    }
}
