use crate::values::{
    Address, Hash32, Name, OperationId, PositiveUsdc, Reference, RequestId, Session, Usdc,
};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

pub const IPC_VERSION: u64 = 1;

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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PurchaseState {
    Reserved,
    Checked,
    AwaitingConsent,
    Submitted,
    Queued,
    Sent,
    PendingVerification,
    Verified,
    Refused,
    Cancelled,
    NotCharged,
    Conflict,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    pub id: RequestId,
    pub body: Body,
}

/// Everything that an agent can ask for. A path, a command, a text to sign or an approval has no place here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Body {
    Hello(Hello),
    Cancel(Session, Cancel),
    Call(Session, Call),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Call {
    SetupWallet,
    GetWallet,
    BuyForecast(BuyForecast),
    GetPurchaseStatus(GetPurchaseStatus),
    OpenForecast(OpenForecast),
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Hello {
    pub installation_id: Name,
    pub profile_id: Name,
}
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Cancel {
    pub request_id: RequestId,
}
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BuyForecast {
    pub entry: Reference,
    pub max_price: PositiveUsdc,
}
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetPurchaseStatus {
    pub operation_id: OperationId,
}
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OpenForecast {
    pub entry: Reference,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Empty {}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Operation {
    Hello,
    Cancel,
    SetupWallet,
    GetWallet,
    BuyForecast,
    GetPurchaseStatus,
    OpenForecast,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    v: u64,
    id: RequestId,
    op: Operation,
    #[serde(default, deserialize_with = "present")]
    session: Option<Session>,
    payload: Value,
}

/// `null` is not the same as a missing field.
fn present<'de, D: Deserializer<'de>>(source: D) -> Result<Option<Session>, D::Error> {
    Session::deserialize(source).map(Some)
}

/// Enough to answer a request that is wrong in any other way, also one of another version.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Head {
    pub version: i64,
    pub id: RequestId,
    pub op: String,
}

impl Head {
    /// `None` for a message that cannot be answered.
    pub fn read(message: &Value) -> Option<Self> {
        let op = message.get("op")?.as_str()?;
        Some(Self {
            version: message.get("v")?.as_i64()?,
            id: RequestId::try_from(message.get("id")?.as_str()?.to_owned()).ok()?,
            // As JavaScript counts the length.
            op: (op.encode_utf16().count() <= 64).then(|| op.to_owned())?,
        })
    }
}

impl Request {
    /// `None` for anything that is not exactly a request of this version.
    pub fn read(message: Value) -> Option<Self> {
        let Envelope {
            v,
            id,
            op,
            session,
            payload,
        } = serde_json::from_value(message).ok()?;
        if v != IPC_VERSION {
            return None;
        }
        fn read<T: for<'de> Deserialize<'de>>(payload: Value) -> Option<T> {
            // An array would also fill a struct.
            payload
                .is_object()
                .then(|| serde_json::from_value(payload).ok())?
        }
        let body = match (op, session) {
            (Operation::Hello, None) => Body::Hello(read(payload)?),
            (Operation::Hello, Some(_)) | (_, None) => return None,
            (Operation::Cancel, Some(session)) => Body::Cancel(session, read(payload)?),
            (Operation::SetupWallet, Some(session)) => {
                read::<Empty>(payload)?;
                Body::Call(session, Call::SetupWallet)
            }
            (Operation::GetWallet, Some(session)) => {
                read::<Empty>(payload)?;
                Body::Call(session, Call::GetWallet)
            }
            (Operation::BuyForecast, Some(session)) => {
                Body::Call(session, Call::BuyForecast(read(payload)?))
            }
            (Operation::GetPurchaseStatus, Some(session)) => {
                Body::Call(session, Call::GetPurchaseStatus(read(payload)?))
            }
            (Operation::OpenForecast, Some(session)) => {
                Body::Call(session, Call::OpenForecast(read(payload)?))
            }
        };
        Some(Self { id, body })
    }
}

/// The type is the last gate: an answer has no field for a key, a signature or a text of the market.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Answer {
    #[serde(rename_all = "camelCase")]
    Hello {
        session: Session,
        generation: u32,
    },
    Cancel {
        outcome: CancelOutcome,
    },
    SetupWallet(SetupState),
    GetWallet(Wallet),
    BuyForecast(Purchase),
    GetPurchaseStatus(PurchaseStatus),
    OpenForecast(Opening),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CancelOutcome {
    /// Says only that the wish has arrived. The answer to the call itself tells whether it came in time.
    Requested,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SetupState {
    pub state: ProfileState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Wallet {
    pub state: ProfileState,
    pub chain_id: u32,
    pub address: Option<Address>,
    /// `None` when it could not be read, which is not zero.
    pub balance: Option<Usdc>,
    pub can_buy: bool,
    pub max_price: Option<Usdc>,
    /// At most 20.
    pub markets: Vec<Address>,
    pub checks: Checks,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Checks {
    pub address: bool,
    pub policy: bool,
    pub signature: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Purchase {
    pub operation_id: OperationId,
    pub state: PurchaseState,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseStatus {
    pub operation_id: OperationId,
    pub state: PurchaseState,
    pub entry: Reference,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tx_hash: Option<Hash32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opens_at: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum Opening {
    Wait {
        entry: Reference,
        opens_at: u64,
        /// Positive.
        retry_after_seconds: u32,
    },
    Open {
        entry: Reference,
        round: Reference,
        seller: Address,
        /// 1 to 16.
        forecast: Vec<AssetForecast>,
    },
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetForecast {
    pub asset: String,
    /// Basis points.
    pub probability: u16,
    pub is_unsure: bool,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Response<'a> {
    Done {
        v: u64,
        id: &'a RequestId,
        op: &'a str,
        ok: True,
        result: &'a Answer,
    },
    Refused {
        v: u64,
        id: &'a RequestId,
        op: &'a str,
        ok: False,
        error: &'a WireError,
    },
}
impl<'a> Response<'a> {
    pub fn new(head: &'a Head, answer: &'a Result<Answer, WireError>) -> Self {
        let Head { id, op, .. } = head;
        let v = IPC_VERSION;
        match answer {
            Ok(result) => Self::Done {
                v,
                id,
                op,
                ok: True,
                result,
            },
            Err(error) => Self::Refused {
                v,
                id,
                op,
                ok: False,
                error,
            },
        }
    }
}

/// `true` and `false` as types, so that a refusal cannot say that it is a success.
#[derive(Debug)]
pub struct True;
#[derive(Debug)]
pub struct False;
impl Serialize for True {
    fn serialize<S: serde::Serializer>(&self, target: S) -> Result<S::Ok, S::Error> {
        target.serialize_bool(true)
    }
}
impl Serialize for False {
    fn serialize<S: serde::Serializer>(&self, target: S) -> Result<S::Ok, S::Error> {
        target.serialize_bool(false)
    }
}
