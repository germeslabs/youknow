//! Reads the buyer's Coinbase project through the helper, a Node program built from
//! `wallet/src/wallet/providers/coinbase/helper-main.ts`. One helper answers one question and ends.
//!
//! The API key goes to the helper in one line of its stdin, never in an argument, the environment or a file. The Wallet
//! Secret has no place in the question. Both sides are tested with `wallet/tests/provider/helper-vectors.json`.
//!
//! ```ignore
//! // Only the question is asked inside the vault. A slow answer must not block a disconnect.
//! let pending = vault.with_api_key(generation, |key| helper.ask(key, &Read::Accounts))??;
//! let answer = pending.wait(&is_cancelled)?;
//! // Before using the answer, check that `generation` is still the current one.
//! ```

mod wire;

use std::io::{Read as _, Write as _};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

use thiserror::Error;
use youknow_wallet_import::ApiKeySecret;
use youknow_wallet_import::vault::Address;

pub use wire::{Account, Answer};

/// Policies are the longest answer.
const MAX_ANSWER_BYTES: u64 = 4 * 1024 * 1024;
const POLL: Duration = Duration::from_millis(50);
/// The helper stops the Coinbase CLI in this time. When the helper is killed, the CLI ends too, because its stdin closes.
const GRACE: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Read {
    Accounts,
    Account(Address),
    UsdcBalance(Address),
    Policies(Address),
}

/// Has no text of Coinbase or of the operating system.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum ReadError {
    #[error("the project of this key has no such account")]
    NotFound,
    #[error("Coinbase received too many requests")]
    RateLimited,
    #[error("the policies of the wallet could not be read completely")]
    PolicyUnverified,
    #[error("the read was cancelled")]
    Cancelled,
    /// Also when the helper does not start, does not answer in time or answers something unknown.
    #[error("Coinbase or its helper does not answer correctly")]
    Unavailable,
}

impl ReadError {
    /// The code in `wallet/src/contracts/public/errors.ts`.
    pub fn code(self) -> &'static str {
        match self {
            Self::NotFound => "not_found",
            Self::RateLimited => "rate_limited",
            Self::PolicyUnverified => "policy_unverified",
            Self::Cancelled => "cancelled",
            Self::Unavailable => "provider_unavailable",
        }
    }
}

/// Files that are installed with the desktop app, as absolute paths. None of them may come from a setting or an agent.
#[derive(Debug, Clone)]
pub struct Helper {
    pub node: PathBuf,
    pub script: PathBuf,
    /// The unpacked `@coinbase/cdp-cli`. The helper compares it with the pinned build.
    pub cli: PathBuf,
    /// For the whole read. A list can have many pages.
    pub timeout: Duration,
}

impl Helper {
    /// Starts the read and hands over the key. Returns as soon as the helper has the question.
    pub fn ask(&self, key: &ApiKeySecret, read: &Read) -> Result<Pending, ReadError> {
        let question = wire::question(key, read)?;
        if ![&self.node, &self.script, &self.cli]
            .iter()
            .all(|path| path.is_absolute())
        {
            return Err(ReadError::Unavailable);
        }

        let mut command = Command::new(&self.node);
        command
            .arg(&self.script)
            .arg(&self.cli)
            .current_dir(&self.cli)
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        // Windows needs it to open a connection. It goes on to the CLI as an argument.
        #[cfg(windows)]
        if let Some(root) = std::env::var_os("SystemRoot") {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command
                .env("SystemRoot", &root)
                .arg(root)
                .creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = command.spawn().map_err(|_| ReadError::Unavailable)?;
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        // From here on dropping it stops the helper, also after an error.
        let (sender, answer) = mpsc::channel();
        let mut pending = Pending {
            child,
            stdin,
            answer,
            read: read.clone(),
            deadline: Instant::now() + self.timeout,
        };
        let (Some(stdin), Some(stdout)) = (pending.stdin.as_mut(), stdout) else {
            return Err(ReadError::Unavailable);
        };
        thread::spawn(move || {
            let mut bytes = Vec::new();
            let is_read = stdout
                .take(MAX_ANSWER_BYTES + 1)
                .read_to_end(&mut bytes)
                .is_ok();
            // Nobody listens any more after a timeout.
            let _ = sender.send(is_read.then_some(bytes));
        });
        stdin
            .write_all(&question)
            .and_then(|()| stdin.flush())
            .map_err(|_| ReadError::Unavailable)?;
        Ok(pending)
    }
}

/// A helper that has its question. Holds no key.
#[derive(Debug)]
pub struct Pending {
    child: Child,
    /// Open while the answer is wanted: closing it cancels the read.
    stdin: Option<ChildStdin>,
    answer: Receiver<Option<Vec<u8>>>,
    read: Read,
    deadline: Instant,
}

impl Pending {
    /// Blocks until the answer, the timeout or `is_cancelled`. The helper is gone when it returns.
    pub fn wait(self, is_cancelled: &AtomicBool) -> Result<Answer, ReadError> {
        loop {
            if is_cancelled.load(Ordering::Acquire) {
                return Err(ReadError::Cancelled);
            }
            let left = self.deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(ReadError::Unavailable);
            }
            match self.answer.recv_timeout(left.min(POLL)) {
                Ok(Some(bytes)) if bytes.len() as u64 <= MAX_ANSWER_BYTES => {
                    return wire::answer(&bytes, &self.read);
                }
                Ok(_) | Err(RecvTimeoutError::Disconnected) => return Err(ReadError::Unavailable),
                Err(RecvTimeoutError::Timeout) => {}
            }
        }
    }
}

impl Drop for Pending {
    fn drop(&mut self) {
        drop(self.stdin.take());
        let until = Instant::now() + GRACE;
        while Instant::now() < until {
            if !matches!(self.child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(Duration::from_millis(5));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
