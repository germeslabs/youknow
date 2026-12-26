//! What the Wallet Service may ask the CLI while the owner's keys are in it. A message is parsed and written again, so
//! the CLI never gets the text that came in. Adding a tool is a security decision.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const MAX_REQUEST_BYTES: usize = 16 * 1024;

/// The two tools for which a process may get the Wallet Secret.
const SIGNING_TOOLS: [&str; 2] = [
    "cdp_evm_accounts_sign_typed_data",
    "cdp_evm_accounts_sign_message",
];

/// What the tools of one process may do.
pub(crate) enum Rights {
    /// The CLI forgets the secret of the API key after one call, so a second one would fail.
    ReadOnce { is_used: bool },
    /// The `params` of the one approved call. Empty after it was sent: there is no second one.
    SignOnce(Option<Value>),
}

impl Rights {
    pub(crate) fn read_once() -> Self {
        Self::ReadOnce { is_used: false }
    }

    /// `None` for every tool that is not one of the two.
    pub(crate) fn sign_once(tool: &str, arguments: &Value) -> Option<Self> {
        SIGNING_TOOLS
            .contains(&tool)
            .then(|| Self::SignOnce(Some(json!({ "name": tool, "arguments": arguments }))))
    }

    pub(crate) fn are_used_up(&self) -> bool {
        matches!(
            self,
            Self::ReadOnce { is_used: true } | Self::SignOnce(None)
        )
    }

    fn approve_call(&mut self, params: Value) -> Option<Value> {
        match self {
            Self::ReadOnce { is_used: true } => None,
            Self::ReadOnce { is_used } => {
                let read: Read = serde_json::from_value(params).ok()?;
                *is_used = read.has_safe_values();
                is_used.then(|| serde_json::to_value(read).ok())?
            }
            Self::SignOnce(call) => call.take().filter(|approved| *approved == params),
        }
    }
}

pub(crate) struct Approved {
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
pub(crate) fn approve(line: &str, rights: &mut Rights) -> Option<Approved> {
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
        ("tools/call", Some(_), Some(params)) => rights.approve_call(params)?,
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
            let approved = approve(&message.to_string(), &mut Rights::read_once())
                .unwrap_or_else(|| panic!("{message}"));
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
            assert!(
                approve(&message.to_string(), &mut Rights::read_once()).is_none(),
                "{message}"
            );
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
            assert!(approve(text, &mut Rights::read_once()).is_none(), "{text}");
        }
    }

    fn calls() -> Vec<(String, Value)> {
        let text = include_str!("../../../../tests/vectors/approvals.json");
        let vectors: Value = serde_json::from_str(text).unwrap();
        ["pay", "open"]
            .map(|kind| {
                let call = &vectors["calls"][kind];
                let tool = call["tool"].as_str().unwrap().to_owned();
                (tool, call["arguments"].clone())
            })
            .into()
    }

    fn call(tool: &str, arguments: &Value) -> String {
        let params = json!({ "name": tool, "arguments": arguments });
        json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": params }).to_string()
    }

    #[test]
    fn passes_on_the_approved_signature_once() {
        for (tool, arguments) in calls() {
            let mut rights = Rights::sign_once(&tool, &arguments).unwrap();
            for message in &vectors().approved[..3] {
                assert!(approve(&message.to_string(), &mut rights).is_some());
            }
            let line = call(&tool, &arguments);
            let approved = approve(&line, &mut rights).unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&approved.line).unwrap(),
                serde_json::from_str::<Value>(&line).unwrap()
            );
            assert!(approve(&line, &mut rights).is_none());
        }
    }

    #[test]
    fn a_wrong_call_uses_the_signature_up() {
        let [(pay, typed), (open, message)] = calls().try_into().unwrap();
        let mut more = typed.clone();
        more["message"]["value"] = json!("50001");
        let mut extra = typed.clone();
        extra["url"] = json!("https://example.com");
        for wrong in [
            call(&pay, &more),
            call(&pay, &extra),
            call(&open, &message),
            call("cdp_evm_accounts_sign_hash", &typed),
            call("cdp_evm_accounts_list", &json!({})),
        ] {
            let mut rights = Rights::sign_once(&pay, &typed).unwrap();
            assert!(approve(&wrong, &mut rights).is_none(), "{wrong}");
            assert!(approve(&call(&pay, &typed), &mut rights).is_none());
        }
    }

    #[test]
    fn reads_once() {
        let approved = vectors().approved;
        let list = approved
            .iter()
            .find(|message| message["method"] == "tools/call")
            .unwrap()
            .to_string();
        let mut rights = Rights::read_once();
        assert!(approve(&list, &mut rights).is_some());
        assert!(rights.are_used_up());
        assert!(approve(&list, &mut rights).is_none());
    }

    #[test]
    fn has_no_right_for_another_tool() {
        for tool in [
            "cdp_evm_accounts_sign_hash",
            "cdp_evm_accounts_sign_transaction",
            "cdp_evm_accounts_export",
            "cdp_evm_accounts_list",
            "",
        ] {
            assert!(Rights::sign_once(tool, &json!({})).is_none(), "{tool}");
        }
    }
}
