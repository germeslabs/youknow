use std::fs::File;
use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};

use crate::error::{Error, Result};
use crate::reconcile::{ChainEvidence, Decision, ReconcileRequest, decide};
use crate::schema;
use crate::session::Session;
use crate::types::{Address, EntryRef, Hash32, OperationId, OrderId, ProfileKey, State};

#[derive(Clone, Copy, Debug)]
pub struct OpenOptions {
    /// Make a new journal when there is none. Use it only while a wallet is set up for the first time. Later a missing
    /// journal is an error.
    pub create: bool,
    /// How long to wait for another process before `storage_unavailable`.
    pub busy_timeout: Duration,
}

impl Default for OpenOptions {
    fn default() -> Self {
        Self {
            create: false,
            busy_timeout: Duration::from_secs(5),
        }
    }
}

/// Values of an order that passed every check. No signature exists yet.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CheckedOrder {
    pub order_id: OrderId,
    pub token: Address,
    pub nonce: Hash32,
    /// USDC base units.
    pub price: u128,
    pub valid_after: u64,
    /// From this second USDC refuses the authorization.
    pub valid_before: u64,
    /// The last second of a first submission.
    pub submit_before: u64,
    /// Start of the round, when the forecast can be opened.
    pub opens_at: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Status {
    pub operation_id: OperationId,
    pub state: State,
    pub entry: EntryRef,
    pub tx_hash: Option<Hash32>,
    pub opens_at: Option<u64>,
    /// A fixed code, never text from the market.
    pub reason: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Reservation {
    Created(OperationId),
    /// This profile already has an operation for the buyer and entry. Report it and pay nothing.
    Existing(Status),
    /// Another profile has it. Nothing else about it is told.
    HeldByAnotherProfile,
}

/// Permission to hand one signed payment to the market once. It exists only after the uncertain state is on disk.
#[derive(Debug)]
#[must_use = "the operation already counts as submitted"]
pub struct SubmissionPermit {
    operation_id: OperationId,
    nonce: Hash32,
}

impl SubmissionPermit {
    pub fn operation_id(&self) -> &OperationId {
        &self.operation_id
    }

    /// The sender compares it with the nonce that it signed.
    pub fn nonce(&self) -> &Hash32 {
        &self.nonce
    }
}

#[derive(Debug)]
pub enum Resend {
    /// Send the original order and signature from memory again.
    Permitted(SubmissionPermit),
    /// Only the chain can tell now.
    ReconcileOnly,
}

/// Answer of the market for a submitted payment. It is a claim, not a proof.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Upstream {
    Queued,
    Sent { tx_hash: Option<Hash32> },
    Done { tx_hash: Option<Hash32> },
    Failed,
}

/// Why nothing was sent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StopReason {
    Declined,
    Disconnected,
    ConsentExpired,
    OrderRefused,
    PolicyDenied,
    WalletLocked,
    TooLate,
}

impl StopReason {
    fn outcome(self) -> (State, &'static str) {
        match self {
            Self::Declined => (State::Cancelled, "declined"),
            Self::Disconnected => (State::Cancelled, "disconnected"),
            Self::ConsentExpired => (State::Cancelled, "consent_expired"),
            Self::OrderRefused => (State::Refused, "order_refused"),
            Self::PolicyDenied => (State::Refused, "policy_denied"),
            Self::WalletLocked => (State::Refused, "wallet_locked"),
            Self::TooLate => (State::Refused, "too_late"),
        }
    }
}

pub struct Journal {
    connection: Connection,
    session: Session,
}

const NOTHING_SENT: &str = "'reserved', 'checked', 'awaiting_consent'";
const MAYBE_SENT: &str = "'submitted', 'queued', 'sent'";

impl Journal {
    /// Opens the journal and settles what earlier processes left behind. The folder must belong to the user alone.
    pub fn open(path: &Path, options: OpenOptions, now: u64) -> Result<Self> {
        if options.create {
            create_private(path)?;
        } else if !path.try_exists()? {
            return Err(Error::Missing);
        }
        let mut connection = Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        connection.busy_timeout(options.busy_timeout)?;
        // A commit must survive a power failure. EXTRA also syncs the folder after the rollback journal is removed;
        // without it a finished commit could be rolled back. macOS needs fullfsync to flush the disk itself.
        connection.pragma_update(None, "synchronous", "EXTRA")?;
        connection.pragma_update(None, "fullfsync", true)?;
        schema::migrate(&mut connection, options.create)?;
        let session = Session::start(path)?;
        let mut journal = Self {
            connection,
            session,
        };
        journal.recover(now)?;
        Ok(journal)
    }

    /// Takes the only place for a payment of this buyer for this entry.
    pub fn reserve(
        &mut self,
        profile: &ProfileKey,
        entry: &EntryRef,
        buyer: &Address,
        now: u64,
    ) -> Result<Reservation> {
        profile.check()?;
        self.recover(now)?;
        let id = OperationId::random()?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing = transaction
            .query_row(
                "SELECT * FROM operations WHERE chain_id = ?1 AND market = ?2 AND buyer = ?3 AND entry_id = ?4
                   AND state NOT IN ('refused', 'cancelled', 'not_charged')",
                params![entry.chain_id, entry.market.as_str(), buyer.as_str(), entry.entry_id],
                |row| Ok(Record::read(row)),
            )
            .optional()?
            .transpose()?;
        if let Some(record) = existing {
            return Ok(if record.profile.is_same_owner(profile) {
                Reservation::Existing(record.status())
            } else {
                Reservation::HeldByAnotherProfile
            });
        }
        transaction.execute(
            "INSERT INTO operations
               (id, installation_id, profile_id, generation, session, chain_id, market, buyer, entry_id, state,
                created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'reserved', ?10, ?10)",
            params![
                id.as_str(),
                profile.installation_id,
                profile.profile_id,
                profile.generation,
                self.session.id(),
                entry.chain_id,
                entry.market.as_str(),
                buyer.as_str(),
                entry.entry_id,
                seconds(now)?,
            ],
        )?;
        transaction.commit()?;
        Ok(Reservation::Created(id))
    }

    /// Stores the checked order. Everything needed to look for the payment later is known before it is signed.
    pub fn record_checked(
        &mut self,
        id: &OperationId,
        order: &CheckedOrder,
        now: u64,
    ) -> Result<()> {
        if order.valid_after >= order.valid_before
            || order.submit_before > order.valid_before
            || order.valid_before > order.opens_at
        {
            return Err(Error::InvalidValue("order times"));
        }
        if order.price == 0 {
            return Err(Error::InvalidValue("price"));
        }
        let (transaction, record) = self.begin(id)?;
        record.require(&[State::Reserved])?;
        let taken: bool = transaction.query_row(
            "SELECT EXISTS (SELECT 1 FROM operations WHERE chain_id = ?1 AND token = ?2 AND buyer = ?3 AND nonce = ?4
               AND state NOT IN ('refused', 'cancelled', 'not_charged'))",
            params![record.entry.chain_id, order.token.as_str(), record.buyer.as_str(), order.nonce.as_str()],
            |row| row.get(0),
        )?;
        if taken {
            return Err(Error::NonceInUse);
        }
        transaction.execute(
            "UPDATE operations SET state = 'checked', token = ?2, nonce = ?3, price = ?4, valid_after = ?5,
               valid_before = ?6, submit_before = ?7, opens_at = ?8, order_id = ?9, updated_at = ?10 WHERE id = ?1",
            params![
                id.as_str(),
                order.token.as_str(),
                order.nonce.as_str(),
                order.price.to_string(),
                seconds(order.valid_after)?,
                seconds(order.valid_before)?,
                seconds(order.submit_before)?,
                seconds(order.opens_at)?,
                order.order_id.as_str(),
                seconds(now)?,
            ],
        )?;
        transaction.commit()?;
        Ok(())
    }

    /// The owner is being asked. The signature comes after the consent and stays in memory.
    pub fn request_consent(&mut self, id: &OperationId, now: u64) -> Result<()> {
        let (transaction, record) = self.begin(id)?;
        record.require(&[State::Checked])?;
        record.require_time_to_submit(now)?;
        set_state(&transaction, id, State::AwaitingConsent, None, None, now)?;
        transaction.commit()?;
        Ok(())
    }

    /// Writes down that the outcome is unknown, then permits the first submission. Without a permit nothing may be sent,
    /// also when this returns a storage error.
    pub fn begin_submission(&mut self, id: &OperationId, now: u64) -> Result<SubmissionPermit> {
        let (transaction, record) = self.begin(id)?;
        record.require(&[State::AwaitingConsent])?;
        record.require_time_to_submit(now)?;
        let nonce = record.nonce.ok_or(Error::Corrupt("order"))?;
        set_state(&transaction, id, State::Submitted, None, None, now)?;
        transaction.commit()?;
        Ok(SubmissionPermit {
            operation_id: id.clone(),
            nonce,
        })
    }

    /// Asks to send the same order and signature again, after a lost response or to poll.
    ///
    /// Until the market has answered once, this may be the first delivery, so the submission deadline applies.
    pub fn resend(&mut self, id: &OperationId, now: u64) -> Result<Resend> {
        let (transaction, record) = self.begin(id)?;
        match record.state {
            State::Queued | State::Sent => {}
            State::Submitted if record.require_time_to_submit(now).is_ok() => {}
            State::Submitted => {
                set_state(
                    &transaction,
                    id,
                    State::PendingVerification,
                    Some("response_lost"),
                    None,
                    now,
                )?;
                transaction.commit()?;
                return Ok(Resend::ReconcileOnly);
            }
            _ => return Ok(Resend::ReconcileOnly),
        }
        let nonce = record.nonce.ok_or(Error::Corrupt("order"))?;
        Ok(Resend::Permitted(SubmissionPermit {
            operation_id: id.clone(),
            nonce,
        }))
    }

    /// Stores what the market says. `Done` and `Failed` both wait for the chain: a failure of the server does not
    /// invalidate the authorization that it has seen.
    pub fn record_upstream(&mut self, id: &OperationId, answer: &Upstream, now: u64) -> Result<()> {
        let (transaction, record) = self.begin(id)?;
        // The chain was asked in the meantime and knows better than a late answer.
        if matches!(
            record.state,
            State::PendingVerification | State::Verified | State::NotCharged | State::Conflict
        ) {
            return Ok(());
        }
        record.require(&[State::Submitted, State::Queued, State::Sent])?;
        let (state, reason, tx_hash) = match answer {
            // The worker queues a payment again after a revert. `sent` stays: a transaction was on its way.
            Upstream::Queued if record.state == State::Sent => return Ok(()),
            Upstream::Queued => (State::Queued, None, None),
            Upstream::Sent { tx_hash } => (State::Sent, None, tx_hash.as_ref()),
            Upstream::Done { tx_hash } => (
                State::PendingVerification,
                Some("market_done"),
                tx_hash.as_ref(),
            ),
            Upstream::Failed => (State::PendingVerification, Some("market_failed"), None),
        };
        set_state(&transaction, id, state, reason, tx_hash, now)?;
        transaction.commit()?;
        Ok(())
    }

    /// Ends an operation of which nothing was sent. A signature that exists already must be dropped by the caller.
    pub fn stop(&mut self, id: &OperationId, reason: StopReason, now: u64) -> Result<()> {
        let (transaction, record) = self.begin(id)?;
        record.require(&[State::Reserved, State::Checked, State::AwaitingConsent])?;
        let (state, reason) = reason.outcome();
        set_state(&transaction, id, state, Some(reason), None, now)?;
        transaction.commit()?;
        Ok(())
    }

    /// Status for the profile that owns the operation. Everybody else gets `NotFound`.
    pub fn status(&mut self, profile: &ProfileKey, id: &OperationId, now: u64) -> Result<Status> {
        self.recover(now)?;
        let record = find(&self.connection, id)?;
        if record.profile.is_same_owner(profile) {
            Ok(record.status())
        } else {
            Err(Error::NotFound)
        }
    }

    /// Payments to look up on the chain, of all profiles, oldest first. For the service only.
    pub fn unresolved(&mut self, now: u64) -> Result<Vec<ReconcileRequest>> {
        self.recover(now)?;
        let mut statement = self.connection.prepare(&format!(
            "SELECT * FROM operations WHERE state IN
               ({MAYBE_SENT}, 'pending_verification') ORDER BY created_at, id",
        ))?;
        let records = statement.query_map([], |row| Ok(Record::read(row)))?;
        records.map(|record| record??.request()).collect()
    }

    /// Applies what the chain shows. Never leads to a new payment.
    pub fn reconcile(&mut self, evidence: &ChainEvidence, now: u64) -> Result<Decision> {
        let id = &evidence.request.operation_id;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let record = find(&transaction, id)?;
        if !matches!(
            record.state,
            State::Submitted | State::Queued | State::Sent | State::PendingVerification
        ) {
            return Err(Error::WrongState);
        }
        if record.request()? != evidence.request {
            return Err(Error::EvidenceMismatch);
        }
        let decision = decide(evidence);
        match &decision {
            Decision::Verified { tx_hash } => {
                set_state(&transaction, id, State::Verified, None, Some(tx_hash), now)?;
            }
            Decision::Conflict { tx_hash, reason } => {
                set_state(
                    &transaction,
                    id,
                    State::Conflict,
                    Some(reason.as_str()),
                    Some(tx_hash),
                    now,
                )?;
            }
            Decision::NotCharged { tx_hash, reason } => {
                // The hash that the market claimed proved nothing, so it goes.
                transaction.execute(
                    "UPDATE operations SET tx_hash = NULL WHERE id = ?1",
                    [id.as_str()],
                )?;
                set_state(
                    &transaction,
                    id,
                    State::NotCharged,
                    Some(reason.as_str()),
                    tx_hash.as_ref(),
                    now,
                )?;
            }
            Decision::Pending(_) => {}
        }
        transaction.commit()?;
        Ok(decision)
    }

    /// Settles operations whose process has ended: its signatures are gone with its memory.
    fn recover(&mut self, now: u64) -> Result<()> {
        let sessions = {
            let mut statement = self.connection.prepare(&format!(
                "SELECT DISTINCT session FROM operations
                 WHERE session <> ?1 AND state IN ({NOTHING_SENT}, {MAYBE_SENT})"
            ))?;
            let rows = statement.query_map([self.session.id()], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<Vec<String>>>()?
        };
        for session in sessions {
            if !self.session.has_ended(&session)? {
                continue;
            }
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute(
                &format!(
                    "UPDATE operations SET state = 'cancelled', reason = 'interrupted', updated_at = ?2
                     WHERE session = ?1 AND state IN ({NOTHING_SENT})"
                ),
                params![session, seconds(now)?],
            )?;
            transaction.execute(
                &format!(
                    "UPDATE operations SET state = 'pending_verification', reason = 'interrupted', updated_at = ?2
                     WHERE session = ?1 AND state IN ({MAYBE_SENT})"
                ),
                params![session, seconds(now)?],
            )?;
            transaction.commit()?;
            self.session.forget(&session);
        }
        Ok(())
    }

    /// Starts a step of an operation that this process holds.
    fn begin(&mut self, id: &OperationId) -> Result<(Transaction<'_>, Record)> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let record = find(&transaction, id)?;
        if record.session != self.session.id() {
            return Err(Error::WrongState);
        }
        Ok((transaction, record))
    }
}

/// Makes the file readable for its owner only, before SQLite writes into it. On Windows the folder decides.
fn create_private(path: &Path) -> Result<()> {
    let mut options = File::options();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    match options.open(path) {
        Ok(_) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(error.into()),
    }
}

fn seconds(value: u64) -> Result<i64> {
    i64::try_from(value).map_err(|_| Error::InvalidValue("time"))
}

/// Keeps the known transaction hash when there is no new one.
fn set_state(
    transaction: &Transaction<'_>,
    id: &OperationId,
    state: State,
    reason: Option<&str>,
    tx_hash: Option<&Hash32>,
    now: u64,
) -> Result<()> {
    transaction.execute(
        "UPDATE operations SET state = ?2, reason = ?3, tx_hash = coalesce(?4, tx_hash), updated_at = ?5 WHERE id = ?1",
        params![id.as_str(), state.as_str(), reason, tx_hash.map(Hash32::as_str), seconds(now)?],
    )?;
    Ok(())
}

fn find(connection: &Connection, id: &OperationId) -> Result<Record> {
    connection
        .query_row(
            "SELECT * FROM operations WHERE id = ?1",
            [id.as_str()],
            |row| Ok(Record::read(row)),
        )
        .optional()?
        .ok_or(Error::NotFound)?
}

struct Record {
    id: OperationId,
    profile: ProfileKey,
    session: String,
    entry: EntryRef,
    buyer: Address,
    state: State,
    reason: Option<String>,
    token: Option<Address>,
    nonce: Option<Hash32>,
    price: Option<u128>,
    valid_before: Option<u64>,
    submit_before: Option<u64>,
    opens_at: Option<u64>,
    tx_hash: Option<Hash32>,
}

impl Record {
    fn read(row: &Row<'_>) -> Result<Self> {
        let text = |name: &str| -> Result<String> { Ok(row.get(name)?) };
        let optional = |name: &str| -> Result<Option<String>> { Ok(row.get(name)?) };
        let time = |name: &str| -> Result<Option<u64>> {
            let value: Option<i64> = row.get(name)?;
            value
                .map(|value| u64::try_from(value).map_err(|_| Error::Corrupt("time")))
                .transpose()
        };
        Ok(Self {
            id: OperationId::parse(&text("id")?)?,
            profile: ProfileKey {
                installation_id: text("installation_id")?,
                profile_id: text("profile_id")?,
                generation: row.get("generation")?,
            },
            session: text("session")?,
            entry: EntryRef {
                chain_id: row.get("chain_id")?,
                market: Address::parse(&text("market")?)?,
                entry_id: row.get("entry_id")?,
            },
            buyer: Address::parse(&text("buyer")?)?,
            state: State::parse(&text("state")?)?,
            reason: optional("reason")?,
            token: optional("token")?
                .as_deref()
                .map(Address::parse)
                .transpose()?,
            nonce: optional("nonce")?
                .as_deref()
                .map(Hash32::parse)
                .transpose()?,
            price: optional("price")?
                .map(|price| price.parse().map_err(|_| Error::Corrupt("price")))
                .transpose()?,
            valid_before: time("valid_before")?,
            submit_before: time("submit_before")?,
            opens_at: time("opens_at")?,
            tx_hash: optional("tx_hash")?
                .as_deref()
                .map(Hash32::parse)
                .transpose()?,
        })
    }

    fn require(&self, allowed: &[State]) -> Result<()> {
        if allowed.contains(&self.state) {
            Ok(())
        } else {
            Err(Error::WrongState)
        }
    }

    fn require_time_to_submit(&self, now: u64) -> Result<()> {
        match (self.submit_before, self.valid_before) {
            (Some(submit_before), Some(valid_before))
                if now <= submit_before && now < valid_before =>
            {
                Ok(())
            }
            (Some(_), Some(_)) => Err(Error::SubmissionExpired),
            _ => Err(Error::Corrupt("order")),
        }
    }

    fn status(self) -> Status {
        Status {
            operation_id: self.id,
            state: self.state,
            entry: self.entry,
            tx_hash: self.tx_hash,
            opens_at: self.opens_at,
            reason: self.reason,
        }
    }

    fn request(self) -> Result<ReconcileRequest> {
        match (self.token, self.nonce, self.price, self.valid_before) {
            (Some(token), Some(nonce), Some(price), Some(valid_before)) => Ok(ReconcileRequest {
                operation_id: self.id,
                entry: self.entry,
                buyer: self.buyer,
                token,
                nonce,
                price,
                valid_before,
            }),
            _ => Err(Error::Corrupt("order")),
        }
    }
}
