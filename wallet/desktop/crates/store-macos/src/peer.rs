//! Which program is at the other end of a Unix socket.
//!
//! macOS gives an audit token of the process that connected. Unlike a process id, it is never given to another process,
//! and it stops being valid when the process starts another program. The code signature behind the token has to meet a
//! requirement. A path, a name or a user id is not enough.
//!
//! This proves which program it is, not who tells it what to do. A script in a signed interpreter such as Node looks
//! exactly like any other script in it, so the packaged service has to be a program of its own.

// The audit token comes from a C interface. The call says why it is sound.
#![allow(unsafe_code)]

use std::mem::size_of;
use std::os::fd::{AsFd, AsRawFd};

use core_foundation::base::TCFType;
use core_foundation::data::CFData;
use security_framework::os::macos::code_signing::{
    Flags, GuestAttributes, SecCode, SecRequirement,
};
use thiserror::Error;

use crate::keychain::is_team;

/// `unbound` in `wallet/src/contracts/public/errors.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("the program at the other end is not the expected one")]
pub struct Unbound;

/// A code signing requirement.
pub struct ProgramIdentity(SecRequirement);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("a program identity needs a team of 10 letters or digits and a signing identifier")]
pub struct InvalidIdentity;

impl ProgramIdentity {
    /// A program that Apple's Developer ID certificate of this team signed under this identifier.
    pub fn developer_id(team: &str, identifier: &str) -> Result<Self, InvalidIdentity> {
        let is_identifier = !identifier.is_empty()
            && identifier
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-'));
        if !is_team(team) || !is_identifier {
            return Err(InvalidIdentity);
        }
        // The two fields mark the intermediate and the leaf certificate of Developer ID.
        Self::parse(&format!(
            "identifier \"{identifier}\" and anchor apple generic \
             and certificate 1[field.1.2.840.113635.100.6.2.6] exists \
             and certificate leaf[field.1.2.840.113635.100.6.1.13] exists \
             and certificate leaf[subject.OU] = \"{team}\""
        ))
    }

    /// Any requirement, for programs that a test can start.
    #[cfg(feature = "testing")]
    pub fn from_requirement(text: &str) -> Result<Self, InvalidIdentity> {
        Self::parse(text)
    }

    fn parse(text: &str) -> Result<Self, InvalidIdentity> {
        text.parse().map(Self).map_err(|_| InvalidIdentity)
    }
}

/// A process that met the requirement when it was checked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Peer {
    pub process_id: u32,
}

/// Checks the process that opened the other end of `socket`. It has to belong to this user.
pub fn verify_peer(socket: &impl AsFd, expected: &ProgramIdentity) -> Result<Peer, Unbound> {
    let token = audit_token(socket)?;
    // bsm/libbsm.h: the effective user is the second number and the process the sixth.
    let (user_id, process_id) = (token[1], token[5]);
    // SAFETY: has no requirements and cannot fail.
    if user_id != unsafe { libc::geteuid() } {
        return Err(Unbound);
    }
    let bytes: Vec<u8> = token.iter().flat_map(|part| part.to_ne_bytes()).collect();
    let bytes = CFData::from_buffer(&bytes);
    let mut process = GuestAttributes::new();
    process.set_audit_token(bytes.as_concrete_TypeRef());
    SecCode::copy_guest_with_attribues(None, &process, Flags::NONE)
        .and_then(|code| code.check_validity(Flags::NONE, &expected.0))
        .map_err(|_| Unbound)?;
    Ok(Peer { process_id })
}

fn audit_token(socket: &impl AsFd) -> Result<[u32; 8], Unbound> {
    let mut token = [0_u32; 8];
    let expected = size_of::<[u32; 8]>() as libc::socklen_t;
    let mut length = expected;
    // SAFETY: `token` has room for `length` bytes, and every value of its bytes is valid.
    let status = unsafe {
        libc::getsockopt(
            socket.as_fd().as_raw_fd(),
            libc::SOL_LOCAL,
            libc::LOCAL_PEERTOKEN,
            token.as_mut_ptr().cast(),
            &mut length,
        )
    };
    if status == 0 && length == expected {
        Ok(token)
    } else {
        Err(Unbound)
    }
}
