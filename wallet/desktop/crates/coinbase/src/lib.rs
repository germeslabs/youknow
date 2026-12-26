//! The private process of the Coinbase CLI. Only this crate gives it a credential.
//!
//! The Wallet Service, which is TypeScript, speaks MCP through [`Session::exchange`] without seeing the key: it gets the
//! lines of the CLI, and its own lines pass only when they are one of the reads in `request.rs` or the one approved signature.
//!
//! ```ignore
//! // The key is used only to start the CLI, so the vault is free again at once.
//! let session = vault.with_api_key(generation, |key| {
//!     cli.open_for_reading(ApiKey { id: key.key_id.expose(), secret: key.key_secret.expose() })
//! })??;
//! ```

mod host;
mod release;
mod request;

use std::ffi::OsString;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use thiserror::Error;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::time::{Instant, timeout_at};
use zeroize::Zeroizing;

use serde_json::Value;

pub use host::{Coinbase, Consent, Keys, Permit};
pub use release::Release;
use request::{Approved, Rights};

const CDP_URL: &str = "https://api.cdp.coinbase.com/platform/v2";
/// The list of tools takes 120 KB, a page of accounts far less.
pub const MAX_ANSWER_BYTES: usize = 1024 * 1024;

/// Has no text of the CLI, of Coinbase or of the operating system.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum CliError {
    #[error("the installed Coinbase CLI is not the pinned build")]
    ArtifactMismatch,
    #[error("the Coinbase CLI cannot be started")]
    NotStarted,
    /// Nothing was sent. A reading session goes on, a signing one ends with a wrong call.
    #[error("this request is not approved")]
    Refused,
    #[error("the Coinbase CLI sent something that cannot be passed on")]
    Malformed,
    #[error("the Coinbase CLI has ended")]
    Exited,
    #[error("the Coinbase CLI did not answer in time")]
    Timeout,
}

impl CliError {
    /// For a log of the host. The Wallet Service gets `provider_unavailable` for all of them.
    pub fn name(self) -> &'static str {
        match self {
            Self::ArtifactMismatch => "artifact_mismatch",
            Self::NotStarted => "not_started",
            Self::Refused => "refused",
            Self::Malformed => "malformed",
            Self::Exited => "exited",
            Self::Timeout => "timeout",
        }
    }
}

/// Enough to read, not to sign. There is no field for the Wallet Secret.
#[derive(Clone, Copy)]
pub struct ApiKey<'a> {
    pub id: &'a [u8],
    pub secret: &'a [u8],
}

/// For one signature. `tool` and `arguments` are the call that the host has built from the approved request, never
/// something that the Wallet Service has sent.
#[derive(Clone, Copy)]
pub struct Signing<'a> {
    pub wallet_secret: &'a [u8],
    pub tool: &'a str,
    pub arguments: &'a Value,
}

/// Files that are installed with the desktop app, as absolute paths. None of them may come from a setting, the Wallet
/// Service or an agent.
#[derive(Debug, Clone)]
pub struct Cli {
    pub node: PathBuf,
    /// The unpacked `@coinbase/cdp-cli`.
    pub package: PathBuf,
    pub release: Release,
    pub answer_timeout: Duration,
    /// Of a whole session. A list can have many pages, but no CLI stays for long.
    pub session_timeout: Duration,
}

impl Cli {
    pub fn new(node: PathBuf, package: PathBuf) -> Self {
        Self {
            node,
            package,
            release: Release::pinned(),
            answer_timeout: Duration::from_secs(15),
            session_timeout: Duration::from_secs(120),
        }
    }

    /// Checks the files and starts the CLI. Call it inside a Tokio runtime.
    pub fn open_for_reading(&self, key: ApiKey<'_>) -> Result<Session, CliError> {
        self.open(key, None, Rights::Read)
    }

    /// Starts a CLI that can make one signature and nothing else: no read, no other text, no second try. The caller has to
    /// drop the session when the approval is withdrawn or its time is over.
    pub fn open_for_signing(
        &self,
        key: ApiKey<'_>,
        signing: Signing<'_>,
    ) -> Result<Session, CliError> {
        let rights = Rights::sign_once(signing.tool, signing.arguments).ok_or(CliError::Refused)?;
        self.open(key, Some(signing.wallet_secret), rights)
    }

    fn open(
        &self,
        key: ApiKey<'_>,
        wallet_secret: Option<&[u8]>,
        rights: Rights,
    ) -> Result<Session, CliError> {
        let package = self.release.verify(&self.package)?;
        if !self.node.is_absolute() {
            return Err(CliError::NotStarted);
        }
        let nowhere = package.join(release::NO_CONFIG);
        let mut allowed = OsString::from("--allow-fs-read=");
        allowed.push(&package);

        let mut command = Command::new(&self.node);
        command
            // Node lets the CLI read its own files and use the network. It cannot write a file or start a program.
            .args(["--permission", "--allow-net"])
            .arg(allowed)
            .arg(package.join("dist").join("index.js"))
            .arg("mcp")
            .current_dir(&package)
            // Built from nothing: no proxy, debug flag, NODE_OPTIONS or login of another CLI profile gets in.
            .env_clear()
            .env("HOME", &nowhere)
            .env("CDP_CONFIG_DIR", &nowhere)
            .env("CDP_ENV", environment_name()?)
            .env("CDP_URL", CDP_URL)
            .env("CDP_KEY_ID", text(key.id)?)
            .env("CDP_KEY_SECRET", text(key.secret)?)
            .env("CDP_NO_HISTORY", "1")
            .env("CDP_NO_UPDATE_CHECK", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            // Warnings and texts of Coinbase. Nobody reads them, so they cannot leak.
            .stderr(Stdio::null())
            .kill_on_drop(true);
        // With its final size, because growing would leave a copy in memory.
        let length = key.secret.len() + wallet_secret.map_or(0, |secret| secret.len() + 1);
        let mut secrets = Zeroizing::new(Vec::with_capacity(length));
        secrets.extend_from_slice(key.secret);
        if let Some(secret) = wallet_secret {
            command.env("CDP_WALLET_SECRET", text(secret)?);
            secrets.push(b'\n');
            secrets.extend_from_slice(secret);
        }
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
            // Node takes the home folder from here, not from HOME.
            command.env("USERPROFILE", &nowhere);
            // Without it Windows cannot open a network connection.
            if let Some(root) = std::env::var_os("SystemRoot") {
                command.env("SystemRoot", root);
            }
        }

        let mut child = command.spawn().map_err(|_| CliError::NotStarted)?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            return Err(CliError::NotStarted);
        };
        Ok(Session {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            secrets,
            rights,
            answer_timeout: self.answer_timeout,
            ends_at: Instant::now() + self.session_timeout,
            is_usable: true,
        })
    }
}

/// The CLI looks for a missing Wallet Secret in the keychain under the name of its environment, whatever the settings
/// folder is. A new random name each time finds nothing. The prefix `live-` means Coinbase's production service.
fn environment_name() -> Result<String, CliError> {
    let mut random = [0; 8];
    getrandom::fill(&mut random).map_err(|_| CliError::NotStarted)?;
    Ok(format!("live-youknow-{:016x}", u64::from_be_bytes(random)))
}

fn text(value: &[u8]) -> Result<&str, CliError> {
    match std::str::from_utf8(value) {
        Ok(text) if !text.is_empty() && !text.contains('\0') => Ok(text),
        _ => Err(CliError::NotStarted),
    }
}

/// One running CLI. Dropping it kills the process.
pub struct Session {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    /// One in a line, only to make sure that the CLI never sends them back.
    secrets: Zeroizing<Vec<u8>>,
    rights: Rights,
    answer_timeout: Duration,
    ends_at: Instant,
    is_usable: bool,
}

impl Session {
    /// Passes one MCP message to the CLI and returns its one answer, or `None` for a notification. Every error but
    /// [`CliError::Refused`] ends the CLI, and so do a signature and dropping the future before it is ready: a late answer would belong
    /// to an older question.
    pub async fn exchange(&mut self, line: &str) -> Result<Option<String>, CliError> {
        if !self.is_usable {
            return Err(CliError::Exited);
        }
        let Some(request) = request::approve(line, &mut self.rights) else {
            if self.rights.are_used_up() {
                self.end();
            }
            return Err(CliError::Refused);
        };
        self.is_usable = false;
        let until = self.ends_at.min(Instant::now() + self.answer_timeout);
        let result = timeout_at(until, self.pass(&request))
            .await
            .unwrap_or(Err(CliError::Timeout));
        self.is_usable = result.is_ok();
        // The Wallet Secret has done its work.
        if result.is_err() || self.rights.are_used_up() {
            self.end();
        }
        result
    }

    fn end(&mut self) {
        self.is_usable = false;
        let _ = self.child.start_kill();
    }

    /// Kills the CLI and waits until it is gone.
    pub async fn close(mut self) {
        let _ = self.child.kill().await;
    }

    async fn pass(&mut self, request: &Approved) -> Result<Option<String>, CliError> {
        self.stdin
            .write_all(request.line.as_bytes())
            .await
            .map_err(|_| CliError::Exited)?;
        self.stdin.flush().await.map_err(|_| CliError::Exited)?;
        if !request.has_answer {
            return Ok(None);
        }
        let mut line = Vec::new();
        let limit = MAX_ANSWER_BYTES as u64 + 1;
        (&mut self.stdout)
            .take(limit)
            .read_until(b'\n', &mut line)
            .await
            .map_err(|_| CliError::Exited)?;
        if line.pop() != Some(b'\n') {
            return Err(if line.len() < MAX_ANSWER_BYTES {
                CliError::Exited
            } else {
                CliError::Malformed
            });
        }
        let line = String::from_utf8(line).map_err(|_| CliError::Malformed)?;
        if repeats_secret(&line, &self.secrets) {
            return Err(CliError::Malformed);
        }
        Ok(Some(line))
    }
}

/// A PEM key can come back with its line breaks escaped in several ways, so each of its lines is looked for.
fn repeats_secret(line: &str, secret: &[u8]) -> bool {
    secret
        .split(|byte| matches!(byte, b'\r' | b'\n'))
        .filter(|part| part.len() >= 12 && !part.starts_with(b"-----"))
        .any(|part| line.as_bytes().windows(part.len()).any(|seen| seen == part))
}
