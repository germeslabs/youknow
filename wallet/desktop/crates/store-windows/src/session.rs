//! The Windows session this process runs in.

// The system calls need it. Every block says why it is sound.
#![allow(unsafe_code)]

use windows::Win32::System::RemoteDesktop::{
    ProcessIdToSessionId, WTS_CONNECTSTATE_CLASS, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_LOCK,
    WTS_SESSIONSTATE_UNLOCK, WTSActive, WTSFreeMemory, WTSINFOEXW, WTSQuerySessionInformationW,
    WTSSessionInfoEx,
};
use windows::core::PWSTR;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionState {
    /// The user is signed in and the desktop is unlocked.
    Unlocked,
    /// Locked, or disconnected as after a closed remote desktop. The owner can come back to it.
    Locked,
    /// Windows does not say, or this is the session of the services, which has no user.
    Unknown,
}

/// The state right now. It is asked again before every use of a credential.
pub fn current() -> SessionState {
    if session_of(std::process::id()).is_none_or(|session| session == 0) {
        return SessionState::Unknown;
    }
    let mut buffer = PWSTR::null();
    let mut length = 0;
    // SAFETY: both pointers are valid for the call. On success Windows gives a buffer that we free below.
    let answer = unsafe {
        WTSQuerySessionInformationW(
            None,
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &raw mut buffer,
            &raw mut length,
        )
    };
    if answer.is_err() || buffer.is_null() {
        return SessionState::Unknown;
    }
    let state = if length as usize >= size_of::<WTSINFOEXW>() {
        // SAFETY: the buffer is at least as long as the structure, which has only numbers. The read needs no alignment.
        let info = unsafe { buffer.0.cast::<WTSINFOEXW>().read_unaligned() };
        if info.Level == 1 {
            // SAFETY: level 1 is the only member of the union.
            let details = unsafe { info.Data.WTSInfoExLevel1 };
            interpret(details.SessionState, details.SessionFlags.cast_unsigned())
        } else {
            SessionState::Unknown
        }
    } else {
        SessionState::Unknown
    };
    // SAFETY: the buffer came from the call above and is not used again.
    unsafe { WTSFreeMemory(buffer.0.cast()) };
    state
}

fn interpret(connection: WTS_CONNECTSTATE_CLASS, lock: u32) -> SessionState {
    match (connection == WTSActive, lock) {
        (true, WTS_SESSIONSTATE_UNLOCK) => SessionState::Unlocked,
        (_, WTS_SESSIONSTATE_UNLOCK | WTS_SESSIONSTATE_LOCK) => SessionState::Locked,
        _ => SessionState::Unknown,
    }
}

/// Whether a process runs in the same session as this one. A process of the same user in another session, such as a
/// scheduled task or a second remote desktop, is not the agent in front of the owner. `true` alone proves nothing about
/// the process.
pub fn is_same_session(process_id: u32) -> bool {
    session_of(process_id).is_some_and(|session| Some(session) == session_of(std::process::id()))
}

fn session_of(process_id: u32) -> Option<u32> {
    let mut session = 0;
    // SAFETY: the pointer is valid for the call.
    unsafe { ProcessIdToSessionId(process_id, &raw mut session) }.ok()?;
    Some(session)
}

#[cfg(test)]
mod tests {
    use windows::Win32::System::RemoteDesktop::{WTS_SESSIONSTATE_UNKNOWN, WTSDisconnected};

    use super::*;

    #[test]
    fn only_an_active_and_unlocked_session_counts() {
        for (connection, lock, expected) in [
            (WTSActive, WTS_SESSIONSTATE_UNLOCK, SessionState::Unlocked),
            (WTSActive, WTS_SESSIONSTATE_LOCK, SessionState::Locked),
            (
                WTSDisconnected,
                WTS_SESSIONSTATE_UNLOCK,
                SessionState::Locked,
            ),
            (WTSActive, WTS_SESSIONSTATE_UNKNOWN, SessionState::Unknown),
            (WTSActive, 7, SessionState::Unknown),
        ] {
            assert_eq!(interpret(connection, lock), expected);
        }
    }

    #[test]
    fn a_process_that_does_not_exist_is_in_no_session() {
        assert!(is_same_session(std::process::id()));
        // Process ids are multiples of four.
        assert!(!is_same_session(u32::MAX));
    }
}
