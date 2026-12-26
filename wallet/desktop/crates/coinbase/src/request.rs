//! What the Wallet Service may ask the CLI while the owner's API key is in it. A message is parsed and written again, so
//! the CLI never gets the text that came in. Adding a tool is a security decision.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const MAX_REQUEST_BYTES: usize = 16 * 1024;

pub struct Approved {
    pub(crate) line: String,
    pub(crate) has_answer: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Message {
    jsonrpc: String,
    id: Option<u32>,
    method: String,
    params: Option<Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "name", content = "arguments", deny_unknown_fields)]
enum Read {
    #[serde(rename = "cdp_evm_accounts_list")]
    Accounts(Page),
    #[serde(rename = "cdp_evm_accounts_get")]
    Account(OneAddress),
    #[serde(rename = "cdp_data_evm_token_balances")]
    Balances(Balances),
    #[serde(rename = "cdp_policy_engine_policies_list")]
    Policies(ProjectPolicies),
    #[serde(rename = "cdp_policy_engine_policies_get")]
    Policy(OnePolicy),
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Page {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    page_token: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct OneAddress {
    address: String,
}

#[derive(Deserialize, Serialize)]
enum Network {
    #[serde(rename = "base-sepolia")]
    BaseSepolia,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Balances {
    network: Network,
    address: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    page_token: Option<String>,
}

#[derive(Deserialize, Serialize)]
enum Scope {
    #[serde(rename = "project")]
    Project,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ProjectPolicies {
    scope: Scope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    page_token: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct OnePolicy {
    policy_id: String,
}

impl Read {
    /// An address and an id become a part of the URL.
    fn has_safe_values(&self) -> bool {
        match self {
            Self::Account(OneAddress { address }) | Self::Balances(Balances { address, .. }) => {
                is_address(address)
            }
            Self::Policy(OnePolicy { policy_id }) => is_uuid(policy_id),
            Self::Accounts(_) | Self::Policies(_) => true,
        }
    }
}

/// `None` for everything that is not on the list. Nothing is said about why.
pub fn approve(line: &str) -> Option<Approved> {
    if line.len() > MAX_REQUEST_BYTES {
        return None;
    }
    let message: Message = serde_json::from_str(line).ok()?;
    if message.jsonrpc != "2.0" {
        return None;
    }
    let method = message.method.as_str();
    let params = match (method, message.id, message.params) {
        ("notifications/initialized", None, None) => {
            return Some(Approved {
                line: format!("{}\n", json!({ "jsonrpc": "2.0", "method": method })),
                has_answer: false,
            });
        }
        ("initialize", Some(_), Some(params)) if params == hello() => params,
        ("tools/list", Some(_), Some(params)) if params == json!({}) => params,
        ("tools/call", Some(_), Some(params)) => {
            let read: Read = serde_json::from_value(params).ok()?;
            if !read.has_safe_values() {
                return None;
            }
            serde_json::to_value(read).ok()?
        }
        _ => return None,
    };
    let request = json!({ "jsonrpc": "2.0", "id": message.id, "method": method, "params": params });
    Some(Approved {
        line: format!("{request}\n"),
        has_answer: true,
    })
}

fn hello() -> Value {
    json!({
        "protocolVersion": "2024-11-05",
        "capabilities": {},
        "clientInfo": { "name": "youknow-wallet", "version": "1" },
    })
}

fn is_address(text: &str) -> bool {
    text.strip_prefix("0x")
        .is_some_and(|digits| digits.len() == 40 && digits.bytes().all(|b| b.is_ascii_hexdigit()))
}

fn is_uuid(text: &str) -> bool {
    text.len() == 36
        && text.bytes().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The TypeScript client sends exactly `approved`, see `wallet/tests/provider/session.test.ts`.
    #[derive(Deserialize)]
    struct Vectors {
        approved: Vec<Value>,
        refused: Vec<Value>,
    }

    fn vectors() -> Vectors {
        let text = include_str!("../../../../tests/provider/cdp-requests.json");
        serde_json::from_str(text).unwrap()
    }

    #[test]
    fn passes_on_every_read_unchanged() {
        for message in vectors().approved {
            let approved = approve(&message.to_string()).unwrap_or_else(|| panic!("{message}"));
            assert_eq!(
                serde_json::from_str::<Value>(&approved.line).unwrap(),
                message
            );
            assert_eq!(approved.line.matches('\n').count(), 1);
            assert_eq!(approved.has_answer, message.get("id").is_some());
        }
    }

    #[test]
    fn refuses_everything_else() {
        for message in vectors().refused {
            assert!(approve(&message.to_string()).is_none(), "{message}");
        }
        for text in [
            "",
            "{",
            "[]",
            r#"{"jsonrpc":"2.0","id":1,"id":2,"method":"tools/list","params":{}}"#,
            r#"{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}} {}"#,
            &format!(
                r#"{{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{{}}}}{}"#,
                " ".repeat(MAX_REQUEST_BYTES)
            ),
        ] {
            assert!(approve(text).is_none(), "{text}");
        }
    }
}
