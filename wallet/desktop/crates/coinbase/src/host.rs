//! The part of the desktop host that the Wallet Service reaches with `open_cdp`, `cdp_exchange` and `close_cdp`.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::Value;
use tokio_util::sync::CancellationToken;
use youknow_wallet_host::{Cdp, CdpId, CdpPurpose, ProfileKey, Reply};
use youknow_wallet_ipc::ErrorCode;

use crate::{ApiKey, Cli, CliError, Session, Signing};

/// The credential store of W05. It lends the keys only while `start` runs, and that only starts a process: nobody waits
/// for Coinbase while the store is open. Both may block.
pub trait Keys: Send + Sync {
    /// Also of a staged set, because the owner chooses the address with it.
    fn lend_api_key(
        &self,
        profile: &ProfileKey,
        start: &mut dyn FnMut(ApiKey<'_>),
    ) -> Result<(), ErrorCode>;
    /// Of the active set only. The second argument of `start` is the Wallet Secret.
    fn lend_signing_keys(
        &self,
        profile: &ProfileKey,
        start: &mut dyn FnMut(ApiKey<'_>, &[u8]),
    ) -> Result<(), ErrorCode>;
}

/// The decisions of the owner, W12.
pub trait Consent: Send + Sync {
    /// Compares the whole request with the approved one and uses the approval up, also when they differ.
    fn take(&self, request: &Value) -> Result<Box<dyn Permit>, ErrorCode>;
}

/// The right to make one signature. Dropping it gives it up.
pub trait Permit: Send {
    /// The tool and the arguments, built from the approved request.
    fn call(&self) -> (&str, &Value);
    /// Right before the call goes out. Yes only once.
    fn claim(&mut self, tool: &str, arguments: &Value) -> Result<(), ErrorCode>;
    /// Fires when the approval is withdrawn.
    fn cancelled(&self) -> CancellationToken;
    /// Unix seconds, the last one in which it may be signed.
    fn deadline(&self) -> u64;
    /// Whether the finished signature may still go out.
    fn release(self: Box<Self>) -> Result<(), ErrorCode>;
}

/// All running CLIs of the desktop app.
pub struct Coinbase {
    parts: Arc<Parts>,
    running: Mutex<Running>,
}
struct Parts {
    cli: Cli,
    keys: Box<dyn Keys>,
    consent: Box<dyn Consent>,
}
#[derive(Default)]
struct Running {
    /// Counts the ends of the service. A CLI that was being started for an earlier one is not kept.
    epoch: u64,
    by_id: HashMap<CdpId, Arc<Process>>,
}

struct Process {
    /// Empty after the end. Locked during an exchange.
    work: tokio::sync::Mutex<Option<Work>>,
    stop: CancellationToken,
    /// Why it was stopped, when that says more than `provider_unavailable`.
    reason: OnceLock<ErrorCode>,
}
struct Work {
    session: Session,
    /// `None` for reading, and for signing after the signature has gone out.
    permit: Option<Box<dyn Permit>>,
}

impl Coinbase {
    pub fn new(cli: Cli, keys: Box<dyn Keys>, consent: Box<dyn Consent>) -> Self {
        Self {
            parts: Arc::new(Parts { cli, keys, consent }),
            running: Mutex::default(),
        }
    }

    fn running(&self) -> MutexGuard<'_, Running> {
        self.running.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Cdp for Coinbase {
    fn open(&self, purpose: CdpPurpose) -> Reply<'_, CdpId> {
        Box::pin(async move {
            let epoch = self.running().epoch;
            let parts = Arc::clone(&self.parts);
            // The store may ask the system, and the files of the CLI are read and compared.
            let work = tokio::task::spawn_blocking(move || parts.start(purpose))
                .await
                .map_err(|_| ErrorCode::Internal)??;

            let limit = work.limit(self.parts.cli.session_timeout);
            let withdrawn = work.permit.as_ref().map(|permit| permit.cancelled());
            let process = Arc::new(Process {
                work: tokio::sync::Mutex::new(Some(work)),
                stop: CancellationToken::new(),
                reason: OnceLock::new(),
            });
            let id = CdpId::random();
            {
                let mut running = self.running();
                if running.epoch != epoch {
                    return Err(ErrorCode::ServiceUnavailable);
                }
                running.by_id.insert(id.clone(), Arc::clone(&process));
            }
            tokio::spawn(process.end_in_time(limit, withdrawn));
            Ok(id)
        })
    }

    fn exchange<'a>(&'a self, id: &'a CdpId, message: Value) -> Reply<'a, Option<Value>> {
        Box::pin(async move {
            let process = self.running().by_id.get(id).cloned();
            let process = process.ok_or(ErrorCode::ProviderUnavailable)?;
            // The client asks one question after another.
            let mut work = process
                .work
                .try_lock()
                .map_err(|_| ErrorCode::ProviderUnavailable)?;
            let answer = match work.as_mut() {
                Some(work) => tokio::select! {
                    biased;
                    () = process.stop.cancelled() => Err(ErrorCode::ProviderUnavailable),
                    answer = work.exchange(&message) => answer,
                },
                None => Err(ErrorCode::ProviderUnavailable),
            };
            if answer.is_err() {
                *work = None;
            }
            answer.map_err(|code| process.reason.get().copied().unwrap_or(code))
        })
    }

    fn close(&self, id: &CdpId) {
        if let Some(process) = self.running().by_id.remove(id) {
            process.stop.cancel();
        }
    }

    fn close_all(&self) {
        let mut running = self.running();
        running.epoch += 1;
        for (_, process) in running.by_id.drain() {
            process.stop.cancel();
        }
    }
}

impl Drop for Coinbase {
    fn drop(&mut self) {
        self.close_all();
    }
}

impl Parts {
    fn start(&self, purpose: CdpPurpose) -> Result<Work, ErrorCode> {
        let mut started = Err(CliError::NotStarted);
        let permit = match purpose {
            CdpPurpose::ReadAccount { profile } => {
                self.keys.lend_api_key(&profile, &mut |key| {
                    started = self.cli.open_for_reading(key);
                })?;
                None
            }
            CdpPurpose::Sign { request } => {
                // First, so that a request with a mistake cannot be tried again.
                let permit = self.consent.take(&request)?;
                let profile = profile_of(&request).ok_or(ErrorCode::InvalidRequest)?;
                let (tool, arguments) = permit.call();
                self.keys
                    .lend_signing_keys(&profile, &mut |key, wallet_secret| {
                        let signing = Signing {
                            wallet_secret,
                            tool,
                            arguments,
                        };
                        started = self.cli.open_for_signing(key, signing);
                    })?;
                Some(permit)
            }
        };
        let session = started.map_err(|_| ErrorCode::ProviderUnavailable)?;
        Ok(Work { session, permit })
    }
}

impl Work {
    /// How long the CLI may stay, and what the client hears after that.
    fn limit(&self, session: Duration) -> (Duration, ErrorCode) {
        let approval = self.permit.as_ref().map(|permit| {
            // The deadline is the last second that still counts.
            let end = UNIX_EPOCH + Duration::from_secs(permit.deadline().saturating_add(1));
            end.duration_since(SystemTime::now()).unwrap_or_default()
        });
        match approval {
            Some(approval) if approval < session => (approval, ErrorCode::ConsentExpired),
            _ => (session, ErrorCode::ProviderUnavailable),
        }
    }

    async fn exchange(&mut self, message: &Value) -> Result<Option<Value>, ErrorCode> {
        let is_call = message["method"] == "tools/call";
        if let (true, Some(permit)) = (is_call, &mut self.permit) {
            let params = &message["params"];
            permit.claim(
                params["name"].as_str().unwrap_or_default(),
                &params["arguments"],
            )?;
        }
        let answer = self.session.exchange(&message.to_string()).await;
        let answer = match answer.map_err(|_| ErrorCode::ProviderUnavailable)? {
            Some(line) => serde_json::from_str::<Value>(&line)
                .ok()
                .filter(Value::is_object)
                .map(Some)
                .ok_or(ErrorCode::ProviderUnavailable)?,
            None => None,
        };
        if is_call && let Some(permit) = self.permit.take() {
            permit.release()?;
        }
        Ok(answer)
    }
}

impl Process {
    /// Nobody has to ask for the end: a service that hangs cannot keep a CLI with a key.
    async fn end_in_time(
        self: Arc<Self>,
        (limit, late): (Duration, ErrorCode),
        withdrawn: Option<CancellationToken>,
    ) {
        let withdrawal = async {
            match withdrawn {
                Some(token) => token.cancelled_owned().await,
                None => std::future::pending().await,
            }
        };
        let reason = tokio::select! {
            () = self.stop.cancelled() => None,
            () = withdrawal => Some(ErrorCode::Cancelled),
            () = tokio::time::sleep(limit) => Some(late),
        };
        if let Some(reason) = reason {
            let _ = self.reason.set(reason);
        }
        self.stop.cancel();
        // Dropping the session kills the CLI. A running exchange sees `stop` and gives the lock back at once.
        *self.work.lock().await = None;
    }
}

fn profile_of(request: &Value) -> Option<ProfileKey> {
    ProfileKey::deserialize(&request["caller"]["profile"]).ok()
}
