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
    verify_with(
        &WindowsHello { window },
        request,
        session::current,
        is_cancelled,
    )
}

/// The questions to Windows, so that the tests can give the answers.
trait Hello {
    fn availability(
        &self,
    ) -> windows::core::Result<IAsyncOperation<UserConsentVerifierAvailability>>;
    /// Opens the dialog.
    fn ask(
        &self,
        text: &str,
    ) -> windows::core::Result<IAsyncOperation<UserConsentVerificationResult>>;
}

struct WindowsHello {
    window: isize,
}

impl Hello for WindowsHello {
    fn availability(
        &self,
    ) -> windows::core::Result<IAsyncOperation<UserConsentVerifierAvailability>> {
        UserConsentVerifier::CheckAvailabilityAsync()
    }

    fn ask(
        &self,
        text: &str,
    ) -> windows::core::Result<IAsyncOperation<UserConsentVerificationResult>> {
        let verifier = factory::<UserConsentVerifier, IUserConsentVerifierInterop>()?;
        // SAFETY: Windows checks the handle. A wrong one gives an error.
        unsafe {
            verifier.RequestVerificationForWindowAsync(
                HWND(self.window as *mut _),
                &HSTRING::from(text),
            )
        }
    }
}

fn verify_with(
    hello: &impl Hello,
    request: &OwnerRequest,
    session: impl Fn() -> SessionState,
    is_cancelled: impl Fn() -> bool,
) -> Result<OwnerPresence, OwnerRefusal> {
    let check = || check_request(session(), is_cancelled(), request.deadline);
    let unsupported = |_| OwnerRefusal::Unsupported;
    check()?;
    let availability = wait(&hello.availability().map_err(unsupported)?, &check)?;
    if availability != UserConsentVerifierAvailability::Available {
        return Err(OwnerRefusal::Unsupported);
    }
    check()?;
    let answer = hello.ask(&request.text).map_err(unsupported)?;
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
    use std::cell::RefCell;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    use windows::Win32::Foundation::E_NOTIMPL;
    use windows::core::{HRESULT, Ref, implement};
    use windows_future::{
        AsyncOperationCompletedHandler, IAsyncInfo, IAsyncInfo_Impl, IAsyncOperation_Impl,
    };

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

    /// Nobody cancels here, so the refusal comes from Windows: a build server has no Windows Hello, and 0 is no window.
    #[test]
    fn without_a_window_nobody_is_verified() {
        let result = verify(0, &request(), || false);
        assert_eq!(result, Err(OwnerRefusal::Unsupported));
    }

    /// A dialog that nobody has answered yet. Notes whether it was closed.
    #[implement(IAsyncOperation<UserConsentVerificationResult>, IAsyncInfo)]
    struct OpenDialog(Arc<AtomicBool>);

    impl IAsyncInfo_Impl for OpenDialog_Impl {
        fn Id(&self) -> windows::core::Result<u32> {
            Ok(1)
        }
        fn Status(&self) -> windows::core::Result<AsyncStatus> {
            Ok(AsyncStatus::Started)
        }
        fn ErrorCode(&self) -> windows::core::Result<HRESULT> {
            Ok(HRESULT(0))
        }
        fn Cancel(&self) -> windows::core::Result<()> {
            self.0.store(true, Ordering::SeqCst);
            Ok(())
        }
        fn Close(&self) -> windows::core::Result<()> {
            Ok(())
        }
    }

    impl IAsyncOperation_Impl<UserConsentVerificationResult> for OpenDialog_Impl {
        fn SetCompleted(
            &self,
            _: Ref<AsyncOperationCompletedHandler<UserConsentVerificationResult>>,
        ) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }
        fn Completed(
            &self,
        ) -> windows::core::Result<AsyncOperationCompletedHandler<UserConsentVerificationResult>>
        {
            Err(E_NOTIMPL.into())
        }
        fn GetResults(&self) -> windows::core::Result<UserConsentVerificationResult> {
            Err(E_NOTIMPL.into())
        }
    }

    struct FakeHello {
        availability: UserConsentVerifierAvailability,
        /// `None` leaves the dialog open.
        answer: Option<UserConsentVerificationResult>,
        /// What the dialogs said.
        asked: RefCell<Vec<String>>,
        is_closed: Arc<AtomicBool>,
    }

    impl FakeHello {
        fn answering(answer: Option<UserConsentVerificationResult>) -> Self {
            Self {
                availability: UserConsentVerifierAvailability::Available,
                answer,
                asked: RefCell::default(),
                is_closed: Arc::default(),
            }
        }

        fn has_asked(&self) -> bool {
            !self.asked.borrow().is_empty()
        }
    }

    impl Hello for FakeHello {
        fn availability(
            &self,
        ) -> windows::core::Result<IAsyncOperation<UserConsentVerifierAvailability>> {
            Ok(IAsyncOperation::ready(Ok(self.availability)))
        }

        fn ask(
            &self,
            text: &str,
        ) -> windows::core::Result<IAsyncOperation<UserConsentVerificationResult>> {
            self.asked.borrow_mut().push(text.to_owned());
            Ok(self.answer.map_or_else(
                || OpenDialog(Arc::clone(&self.is_closed)).into(),
                |answer| IAsyncOperation::ready(Ok(answer)),
            ))
        }
    }

    #[test]
    fn a_yes_of_the_owner_is_good_for_the_request_that_the_dialog_showed() {
        let hello = FakeHello::answering(Some(UserConsentVerificationResult::Verified));
        let request = request();
        let presence = verify_with(&hello, &request, || SessionState::Unlocked, || false).unwrap();
        assert_eq!(*hello.asked.borrow(), ["Pay 10 test USDC"]);
        assert_eq!(presence, OwnerPresence::of(&request));
    }

    #[test]
    fn a_no_of_the_owner_verifies_nobody() {
        let hello = FakeHello::answering(Some(UserConsentVerificationResult::Canceled));
        let result = verify_with(&hello, &request(), || SessionState::Unlocked, || false);
        assert_eq!(result, Err(OwnerRefusal::Declined));
    }

    #[test]
    fn no_dialog_opens_without_windows_hello() {
        for availability in [
            UserConsentVerifierAvailability::DeviceNotPresent,
            UserConsentVerifierAvailability::NotConfiguredForUser,
            UserConsentVerifierAvailability::DisabledByPolicy,
            UserConsentVerifierAvailability::DeviceBusy,
        ] {
            let hello = FakeHello {
                availability,
                ..FakeHello::answering(Some(UserConsentVerificationResult::Verified))
            };
            let result = verify_with(&hello, &request(), || SessionState::Unlocked, || false);
            assert_eq!(result, Err(OwnerRefusal::Unsupported));
            assert!(!hello.has_asked(), "{availability:?}");
        }
    }

    #[test]
    fn no_dialog_opens_for_a_request_that_is_already_over() {
        let late = OwnerRequest {
            deadline: Instant::now(),
            ..request()
        };
        for (request, state, is_cancelled, refusal) in [
            (request(), SessionState::Locked, false, OwnerRefusal::Locked),
            (
                request(),
                SessionState::Unknown,
                false,
                OwnerRefusal::Unsupported,
            ),
            (
                request(),
                SessionState::Unlocked,
                true,
                OwnerRefusal::Cancelled,
            ),
            (late, SessionState::Unlocked, false, OwnerRefusal::Expired),
        ] {
            let hello = FakeHello::answering(Some(UserConsentVerificationResult::Verified));
            let result = verify_with(&hello, &request, || state, || is_cancelled);
            assert_eq!(result, Err(refusal));
            assert!(!hello.has_asked(), "{refusal:?}");
        }
    }

    /// Each of them happens only after the dialog has opened.
    #[test]
    fn a_lock_a_cancellation_and_the_deadline_close_the_open_dialog() {
        let hello = FakeHello::answering(None);
        let lock = || {
            if hello.has_asked() {
                SessionState::Locked
            } else {
                SessionState::Unlocked
            }
        };
        let result = verify_with(&hello, &request(), lock, || false);
        assert_eq!(result, Err(OwnerRefusal::Locked));
        assert!(hello.is_closed.load(Ordering::SeqCst));

        let hello = FakeHello::answering(None);
        let cancel = || hello.has_asked();
        let result = verify_with(&hello, &request(), || SessionState::Unlocked, cancel);
        assert_eq!(result, Err(OwnerRefusal::Cancelled));
        assert!(hello.is_closed.load(Ordering::SeqCst));

        let hello = FakeHello::answering(None);
        let short = OwnerRequest {
            deadline: Instant::now() + Duration::from_millis(500),
            ..request()
        };
        let result = verify_with(&hello, &short, || SessionState::Unlocked, || false);
        assert_eq!(result, Err(OwnerRefusal::Expired));
        assert!(hello.has_asked());
        assert!(hello.is_closed.load(Ordering::SeqCst));
    }
}
