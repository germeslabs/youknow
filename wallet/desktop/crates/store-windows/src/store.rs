// The system calls need it. Every block says why it is sound.
#![allow(unsafe_code)]

use std::ptr;

use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_NOT_FOUND};
use windows::Win32::Security::Credentials::{
    CRED_MAX_CREDENTIAL_BLOB_SIZE, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
    CRED_TYPE_MAXIMUM, CREDENTIALW, CredDeleteW, CredFree, CredGetSessionTypes, CredReadW,
    CredWriteW,
};
use windows::core::{Error, PCWSTR, PWSTR};
use youknow_wallet_import::Secret;
use youknow_wallet_import::store::{ItemName, SecretItems, StoreError};
use zeroize::Zeroize;

use crate::session::{self, SessionState};

/// Generic credentials of the signed-in user, kept on this computer only.
///
/// The Credential Manager stays open while the desktop is locked, so every call asks for the session first. A lock in the
/// middle of a call is noticed by the next one.
pub struct WindowsStore {
    session: fn() -> SessionState,
}

impl WindowsStore {
    #[expect(
        clippy::new_without_default,
        reason = "a store is opened, not defaulted"
    )]
    pub fn new() -> Self {
        Self {
            session: session::current,
        }
    }

    /// Checked before every call: a store that Windows has turned off must not look like an empty one.
    fn ready(&self) -> Result<(), StoreError> {
        match (self.session)() {
            SessionState::Unlocked => {}
            SessionState::Locked => return Err(StoreError::Locked),
            SessionState::Unknown => return Err(StoreError::Unavailable),
        }
        let mut persistence = [0; CRED_TYPE_MAXIMUM.0 as usize];
        // SAFETY: the binding passes the length of the array along with it.
        unsafe { CredGetSessionTypes(&mut persistence) }.map_err(|error| store_error(&error))?;
        // A policy can forbid credentials, or keep them only until the user signs out.
        if persistence[CRED_TYPE_GENERIC.0 as usize] >= CRED_PERSIST_LOCAL_MACHINE.0 {
            Ok(())
        } else {
            Err(StoreError::Unavailable)
        }
    }
}

impl SecretItems for WindowsStore {
    fn probe(&self) -> Result<(), StoreError> {
        self.ready()
    }

    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError> {
        self.ready()?;
        write(name.as_str(), value.expose())
    }

    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError> {
        self.ready()?;
        read(name.as_str())
    }

    fn delete(&self, name: &ItemName) -> Result<(), StoreError> {
        self.ready()?;
        delete(name.as_str())
    }
}

fn write(target: &str, value: &[u8]) -> Result<(), StoreError> {
    let size = u32::try_from(value.len()).map_err(|_| StoreError::Unavailable)?;
    if size > CRED_MAX_CREDENTIAL_BLOB_SIZE {
        return Err(StoreError::Unavailable);
    }
    let mut target = wide(target);
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: PWSTR(target.as_mut_ptr()),
        CredentialBlobSize: size,
        CredentialBlob: value.as_ptr().cast_mut(),
        // Not `ENTERPRISE`, which can copy the credential to other computers of the user.
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        ..Default::default()
    };
    // SAFETY: the name ends with a zero, the size belongs to the value, and both outlive the call, which only reads them.
    unsafe { CredWriteW(&raw const credential, 0) }.map_err(|error| store_error(&error))
}

fn read(target: &str) -> Result<Option<Secret>, StoreError> {
    let target = wide(target);
    let mut found: *mut CREDENTIALW = ptr::null_mut();
    // SAFETY: the name ends with a zero and the pointer is valid for the call.
    let answer = unsafe {
        CredReadW(
            PCWSTR(target.as_ptr()),
            CRED_TYPE_GENERIC,
            None,
            &raw mut found,
        )
    };
    match answer {
        Ok(()) if found.is_null() => Err(StoreError::Unavailable),
        Ok(()) => {
            // SAFETY: after a success `found` is one credential that belongs to us until `CredFree`, and nobody else has a
            // reference to it or to its value.
            let value = unsafe {
                let credential = &*found;
                let value = if credential.CredentialBlob.is_null() {
                    Vec::new()
                } else {
                    let blob = std::slice::from_raw_parts_mut(
                        credential.CredentialBlob,
                        credential.CredentialBlobSize as usize,
                    );
                    let value = blob.to_vec();
                    // `CredFree` does not clear the memory.
                    blob.zeroize();
                    value
                };
                CredFree(found.cast());
                value
            };
            Ok(Some(Secret::new(value)))
        }
        Err(error) if error.code() == ERROR_NOT_FOUND.to_hresult() => Ok(None),
        Err(error) => Err(store_error(&error)),
    }
}

fn delete(target: &str) -> Result<(), StoreError> {
    let target = wide(target);
    // SAFETY: the name ends with a zero.
    match unsafe { CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, None) } {
        Err(error) if error.code() != ERROR_NOT_FOUND.to_hresult() => Err(store_error(&error)),
        _ => Ok(()),
    }
}

/// The text of a system error is dropped on purpose.
fn store_error(error: &Error) -> StoreError {
    if error.code() == ERROR_ACCESS_DENIED.to_hresult() {
        StoreError::Denied
    } else {
        StoreError::Unavailable
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::process::Command;

    use windows::Win32::Foundation::ERROR_NO_SUCH_LOGON_SESSION;
    use youknow_wallet_import::store::ProfileScope;
    use youknow_wallet_import::testing::{Marker, address, check_adapter, check_blocked_adapter};
    use youknow_wallet_import::vault::{Vault, VaultError};

    use super::*;

    /// Tests of the store itself do not depend on whether somebody sits at the computer.
    fn unlocked() -> WindowsStore {
        WindowsStore {
            session: || SessionState::Unlocked,
        }
    }

    /// Deletes the credential also when a test fails.
    struct Temporary(String);
    impl Drop for Temporary {
        fn drop(&mut self) {
            let _ = delete(&self.0);
        }
    }

    fn manifest(installation: &str, profile: &str) -> Temporary {
        Temporary(format!(
            "markets.youknow.wallet/buyer/84532/{installation}/{profile}/manifest"
        ))
    }

    #[test]
    fn the_credential_manager_passes_the_checks_for_an_adapter() {
        // The checks leave these two behind. They hold no credential.
        let _cleanup = ["first", "second"].map(|profile| manifest("adapter-check", profile));
        check_adapter(unlocked);
    }

    #[test]
    fn a_locked_or_unknown_session_closes_the_store() {
        let with = |session| WindowsStore { session };
        check_blocked_adapter(&with(|| SessionState::Locked), StoreError::Locked);
        check_blocked_adapter(&with(|| SessionState::Unknown), StoreError::Unavailable);
    }

    #[test]
    fn a_lock_between_the_approval_and_the_signature_stops_the_signature() {
        thread_local!(static SESSION: Cell<SessionState> = const { Cell::new(SessionState::Unlocked) });
        let _cleanup = manifest("lock-check", "buyer");
        let scope = ProfileScope::new("lock-check", "buyer").unwrap();
        let store = WindowsStore {
            session: || SESSION.get(),
        };
        let mut vault = Vault::new(store, scope);
        let marker = Marker::new(3);
        let generation = vault.stage(&marker.secrets()).unwrap();
        vault.commit(generation, address('a')).unwrap();
        let sign = |vault: &Vault<_>| {
            vault.with_buyer_secrets(generation, |secrets| marker.is_same(secrets))
        };
        assert_eq!(sign(&vault), Ok(true));

        SESSION.set(SessionState::Locked);
        assert_eq!(sign(&vault), Err(VaultError::WalletLocked));
        assert_eq!(vault.reopen(), Err(VaultError::WalletLocked));

        SESSION.set(SessionState::Unlocked);
        assert_eq!(
            vault.reopen().unwrap().active.unwrap().generation,
            generation
        );
        vault.erase().unwrap();
    }

    #[test]
    fn a_value_has_at_most_2560_bytes() {
        let target = "markets.youknow.wallet/test/limit";
        let _cleanup = Temporary(target.to_owned());
        let largest = vec![0xa5; CRED_MAX_CREDENTIAL_BLOB_SIZE as usize];
        write(target, &largest).unwrap();
        assert_eq!(write(target, &[1; 2561]), Err(StoreError::Unavailable));
        let stored = read(target).unwrap().unwrap();
        assert_eq!(
            stored.expose(),
            largest,
            "the refused write changed nothing"
        );
        write(target, &[]).unwrap();
        assert_eq!(read(target).unwrap().unwrap().expose(), b"");
    }

    #[test]
    fn a_refusal_and_a_missing_store_are_not_an_empty_store() {
        let error = |code: windows::Win32::Foundation::WIN32_ERROR| Error::from(code.to_hresult());
        assert_eq!(store_error(&error(ERROR_ACCESS_DENIED)), StoreError::Denied);
        assert_eq!(
            store_error(&error(ERROR_NO_SUCH_LOGON_SESSION)),
            StoreError::Unavailable
        );
    }

    const SAME_USER: &str = "markets.youknow.wallet/test/same-user";

    /// Not a wish but a fact to remember: this is why the store alone does not allow wallet actions. When this test fails,
    /// Windows has become safer, and the decision in the specification can be looked at again.
    #[test]
    fn any_other_program_of_the_same_user_can_read_a_credential() {
        let _cleanup = Temporary(SAME_USER.to_owned());
        write(SAME_USER, b"marker").unwrap();
        // Another file, so that Windows cannot take it for the program that wrote the credential.
        let folder = tempfile::tempdir().unwrap();
        let other = folder.path().join("unrelated.exe");
        std::fs::copy(std::env::current_exe().unwrap(), &other).unwrap();
        let outcome = Command::new(&other)
            .args(["--ignored", "--exact", "store::tests::unrelated_program"])
            .output()
            .unwrap();
        let output = String::from_utf8_lossy(&outcome.stdout);
        assert!(
            outcome.status.success() && output.contains("1 passed"),
            "{output}"
        );
    }

    #[test]
    #[ignore = "started by the test above"]
    fn unrelated_program() {
        assert_eq!(read(SAME_USER).unwrap().unwrap().expose(), b"marker");
    }
}
