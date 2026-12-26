//! What the Wallet Service asks to have signed. The examples are in `wallet/tests/vectors/approvals.json`.

use crate::values::{Address, Amount, Hash32, Number, Reference, RequestId};
use serde::Deserialize;
use serde_json::{Value, json};

pub const SIGN_TYPED_DATA: &str = "cdp_evm_accounts_sign_typed_data";
pub const SIGN_MESSAGE: &str = "cdp_evm_accounts_sign_message";

/// The limit of the market, in UTF-16 units, as TypeScript counts.
const MAX_ORDER_ID: usize = 100;

/// The only network of the first release and its USDC. The window says "USDC", so another token must not get there.
pub(crate) const CHAIN_ID: u64 = 84_532;
pub(crate) const NETWORK: &str = "Base Sepolia (test network)";
const USDC: &str = "0x036cbd53842c5426634e7929541ec2318f3dcf7e";

/// The approval is bound to every field.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub request_id: RequestId,
    pub caller: Caller,
    pub policy_revision: String,
    /// The last second, in Unix time, in which it may be signed.
    pub deadline: u64,
    pub action: Action,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Caller {
    pub connection_id: String,
    pub client: Client,
    pub profile: Profile,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Client {
    Codex,
    ClaudeCode,
}

impl Client {
    pub fn name(self) -> &'static str {
        match self {
            Self::Codex => "Codex",
            Self::ClaudeCode => "Claude Code",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Profile {
    pub installation_id: String,
    pub profile_id: String,
    pub generation: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Action {
    Pay(Payment),
    Open(Opening),
}

/// `CheckedOrder` of the TypeScript contracts, without the typed data: it is built here from the approved fields.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Payment {
    /// Text of the market. It is compared, never shown.
    pub order_id: String,
    pub entry: Reference,
    pub round_id: Number,
    pub seller: Address,
    pub commit_hash: Hash32,
    pub usdc: Address,
    pub authorization: Authorization,
}

/// USDC's `TransferWithAuthorization`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Authorization {
    pub from: Address,
    pub to: Address,
    pub value: Amount,
    pub valid_after: Number,
    pub valid_before: Number,
    pub nonce: Hash32,
}

/// A bought forecast that becomes visible to the agent.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Opening {
    pub entry: Reference,
    pub buyer: Address,
    pub expires_at: Number,
}

/// The one call that the Coinbase child process may get for an approval.
#[derive(Debug, Clone, PartialEq)]
pub struct SignCall {
    pub tool: &'static str,
    pub arguments: Value,
}

impl Request {
    /// Whether the window can show it truthfully. The rules of the market were checked by the Wallet Service.
    pub(crate) fn is_presentable(&self) -> bool {
        match &self.action {
            Action::Pay(payment) => {
                let authorization = &payment.authorization;
                (1..=MAX_ORDER_ID).contains(&payment.order_id.encode_utf16().count())
                    && payment.entry.chain_id == CHAIN_ID
                    && payment.usdc.as_str() == USDC
                    && authorization.to == payment.entry.market
                    && authorization.value.0 > 0
                    && authorization.valid_after.0 == 0
                    && self.deadline < authorization.valid_before.0
            }
            Action::Open(opening) => {
                opening.entry.chain_id == CHAIN_ID && self.deadline <= opening.expires_at.0
            }
        }
    }
}

impl Action {
    /// Built from the fields that the owner saw, so nothing else can be signed.
    pub(crate) fn sign_call(&self) -> SignCall {
        match self {
            Self::Pay(payment) => SignCall {
                tool: SIGN_TYPED_DATA,
                arguments: typed_data(payment),
            },
            Self::Open(opening) => SignCall {
                tool: SIGN_MESSAGE,
                arguments: json!({
                    "address": opening.buyer.as_str(),
                    "message": open_message(opening),
                }),
            },
        }
    }
}

fn typed_data(payment: &Payment) -> Value {
    let Authorization {
        from,
        to,
        value,
        valid_after,
        valid_before,
        nonce,
    } = &payment.authorization;
    let field = |name: &str, kind: &str| json!({ "name": name, "type": kind });
    json!({
        "address": from.as_str(),
        "domain": {
            "name": "USDC",
            "version": "2",
            "chainId": payment.entry.chain_id,
            "verifyingContract": payment.usdc.as_str(),
        },
        "types": {
            "EIP712Domain": [
                field("name", "string"),
                field("version", "string"),
                field("chainId", "uint256"),
                field("verifyingContract", "address"),
            ],
            "TransferWithAuthorization": [
                field("from", "address"),
                field("to", "address"),
                field("value", "uint256"),
                field("validAfter", "uint256"),
                field("validBefore", "uint256"),
                field("nonce", "bytes32"),
            ],
        },
        "primaryType": "TransferWithAuthorization",
        "message": {
            "from": from.as_str(),
            "to": to.as_str(),
            "value": value.to_string(),
            "validAfter": valid_after.to_string(),
            "validBefore": valid_before.to_string(),
            "nonce": nonce.as_str(),
        },
    })
}

/// Equal to `openForecastMessage` in `shared/src/open-message.ts`, byte by byte.
fn open_message(opening: &Opening) -> String {
    let Reference {
        chain_id,
        market,
        id,
    } = &opening.entry;
    format!(
        "youknow open\nchainId: {chain_id}\nmarket: {market}\nentryId: {id}\nbuyer: {}\nexpiresAt: {}",
        opening.buyer, opening.expires_at
    )
}
