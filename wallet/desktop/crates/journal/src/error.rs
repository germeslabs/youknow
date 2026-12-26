pub type Result<T> = std::result::Result<T, Error>;

/// The texts are for the log of the service. They hold no value from the journal or from the market.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// The journal cannot be read or written. The caller must not sign or send anything.
    #[error("purchase journal: {0}")]
    Storage(#[from] rusqlite::Error),
    #[error("purchase journal: {0}")]
    Io(#[from] std::io::Error),
    #[error("the system gave no random bytes")]
    Random,
    /// The journal of an existing wallet is gone. A new empty one could hide a payment that is still open.
    #[error("the purchase journal of this wallet is missing")]
    Missing,
    #[error("the file is not a purchase journal")]
    NotAJournal,
    #[error("a newer version of the wallet wrote the purchase journal, schema {0}")]
    NewerSchema(i64),
    /// A stored value is not one this version writes.
    #[error("the purchase journal has a wrong {0}")]
    Corrupt(&'static str),
    #[error("invalid {0}")]
    InvalidValue(&'static str),
    /// Also the answer for an operation of another profile, so that a guessed id tells nothing.
    #[error("operation not found")]
    NotFound,
    /// The operation is not in a state that allows this step, or another running process holds it.
    #[error("the operation does not allow this step now")]
    WrongState,
    /// Another live operation of this buyer has the same nonce.
    #[error("another operation has this nonce")]
    NonceInUse,
    /// Too late to submit a payment for the first time. The authorization itself may still be valid.
    #[error("too late to submit this payment")]
    SubmissionExpired,
    #[error("the evidence is about another payment")]
    EvidenceMismatch,
}

impl Error {
    /// The code of `wallet/src/contracts/public/errors.ts` that the agent may see.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Storage(_)
            | Self::Io(_)
            | Self::Random
            | Self::Missing
            | Self::NotAJournal
            | Self::NewerSchema(_)
            | Self::Corrupt(_) => "storage_unavailable",
            Self::NotFound => "not_found",
            Self::NonceInUse => "order_mismatch",
            Self::SubmissionExpired => "order_expired",
            Self::InvalidValue(_) | Self::WrongState | Self::EvidenceMismatch => "internal",
        }
    }
}
