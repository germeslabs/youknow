use serde::{Deserialize, Serialize};

/// The codes of `wallet/src/contracts/public/errors.ts`. The service sends only the code, never a text: an error of the
/// store or of Coinbase could carry a secret or an instruction to the model.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    InvalidRequest,
    NotFound,
    RateLimited,
    MarketUnavailable,
    ChainUnavailable,
    ServiceUnavailable,
    UnsupportedVersion,
    Unbound,
    WalletNotConfigured,
    WalletDisabled,
    WalletLocked,
    StorageUnavailable,
    IsolationUnverified,
    PolicyUnverified,
    PolicyDenied,
    OrderMismatch,
    OrderExpired,
    PriceTooHigh,
    InsufficientBalance,
    NotForSale,
    NotBought,
    NotDelivered,
    AlreadyBought,
    OperationInProgress,
    ConsentDeclined,
    ConsentExpired,
    Cancelled,
    PendingVerification,
    PurchaseConflict,
    ForecastMismatch,
    DeletePending,
    ProviderUnavailable,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WireError {
    pub code: ErrorCode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_after_seconds: Option<u32>,
}
impl From<ErrorCode> for WireError {
    fn from(code: ErrorCode) -> Self {
        Self {
            code,
            retry_after_seconds: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProfileState {
    Unconfigured,
    Importing,
    ChoosingAddress,
    VerifyingPolicy,
    Ready,
    Blocked,
    Disabled,
    DeletePending,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Checks {
    pub address: bool,
    pub policy: bool,
    pub signature: bool,
}
