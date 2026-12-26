//! The one question and the one answer, each a JSON object in a line.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use youknow_wallet_import::ApiKeySecret;
use youknow_wallet_import::vault::Address;
use zeroize::Zeroizing;

use crate::{Read, ReadError};

const VERSION: u8 = 1;
/// The helper refuses a longer question.
const MAX_QUESTION_BYTES: usize = 16 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Account {
    pub address: Address,
    /// Chosen in Coinbase by anybody with access to the project. Two accounts can have equal names.
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Answer {
    Accounts(Vec<Account>),
    Account(Account),
    /// In base units.
    UsdcBalance(u128),
    /// `{ account, project, attached }` with the objects of Coinbase's API. Only the policy check reads them.
    Policies(Value),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Question<'a> {
    version: u8,
    operation: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    address: Option<&'a str>,
    key_id: &'a str,
    key_secret: &'a str,
}

pub(crate) fn question(key: &ApiKeySecret, read: &Read) -> Result<Zeroizing<Vec<u8>>, ReadError> {
    let (operation, address) = match read {
        Read::Accounts => ("list_accounts", None),
        Read::Account(address) => ("get_account", Some(address)),
        Read::UsdcBalance(address) => ("usdc_balance", Some(address)),
        Read::Policies(address) => ("read_policies", Some(address)),
    };
    let text = |bytes| std::str::from_utf8(bytes).map_err(|_| ReadError::Unavailable);
    let question = Question {
        version: VERSION,
        operation,
        address: address.map(Address::as_str),
        key_id: text(key.key_id.expose())?,
        key_secret: text(key.key_secret.expose())?,
    };
    // An escaped byte takes at most six. The buffer never grows, so it leaves no copy of the key behind.
    let capacity = 256 + 6 * (question.key_id.len() + question.key_secret.len());
    let mut line = Zeroizing::new(Vec::with_capacity(capacity));
    serde_json::to_writer(&mut *line, &question).map_err(|_| ReadError::Unavailable)?;
    line.push(b'\n');
    debug_assert!(line.len() <= capacity);
    if line.len() > MAX_QUESTION_BYTES {
        return Err(ReadError::Unavailable);
    }
    Ok(line)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    version: u8,
    ok: bool,
    value: Option<Value>,
    code: Option<String>,
    /// For a log of the helper itself. The service needs only the code.
    #[serde(rename = "outcome")]
    _outcome: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawAccount {
    address: String,
    name: Option<String>,
}

pub(crate) fn answer(bytes: &[u8], read: &Read) -> Result<Answer, ReadError> {
    let line = bytes.strip_suffix(b"\n").ok_or(ReadError::Unavailable)?;
    let envelope: Envelope = serde_json::from_slice(line).map_err(|_| ReadError::Unavailable)?;
    if envelope.version != VERSION {
        return Err(ReadError::Unavailable);
    }
    match (envelope.ok, envelope.value, envelope.code) {
        (true, Some(value), None) => value_of(value, read),
        (false, None, Some(code)) => Err(match code.as_str() {
            "not_found" => ReadError::NotFound,
            "rate_limited" => ReadError::RateLimited,
            "policy_unverified" => ReadError::PolicyUnverified,
            "cancelled" => ReadError::Cancelled,
            _ => ReadError::Unavailable,
        }),
        _ => Err(ReadError::Unavailable),
    }
}

fn value_of(value: Value, read: &Read) -> Result<Answer, ReadError> {
    match read {
        Read::Accounts => parse::<Vec<RawAccount>>(value)?
            .into_iter()
            .map(account)
            .collect::<Result<_, _>>()
            .map(Answer::Accounts),
        Read::Account(wanted) => {
            let found = account(parse(value)?)?;
            if found.address == *wanted {
                Ok(Answer::Account(found))
            } else {
                Err(ReadError::Unavailable)
            }
        }
        Read::UsdcBalance(_) => {
            let digits: String = parse(value)?;
            // `parse` of Rust also accepts a plus sign.
            if !digits.bytes().all(|byte| byte.is_ascii_digit()) {
                return Err(ReadError::Unavailable);
            }
            digits
                .parse()
                .map(Answer::UsdcBalance)
                .map_err(|_| ReadError::Unavailable)
        }
        Read::Policies(_) if value.is_object() => Ok(Answer::Policies(value)),
        Read::Policies(_) => Err(ReadError::Unavailable),
    }
}

fn account(raw: RawAccount) -> Result<Account, ReadError> {
    Ok(Account {
        address: Address::new(&raw.address).map_err(|_| ReadError::Unavailable)?,
        name: raw.name,
    })
}

fn parse<T: DeserializeOwned>(value: Value) -> Result<T, ReadError> {
    serde_json::from_value(value).map_err(|_| ReadError::Unavailable)
}

#[cfg(test)]
mod tests {
    use super::*;
    use youknow_wallet_import::Secret;

    const VECTORS: &str = include_str!("../../../../tests/provider/helper-vectors.json");

    fn vectors() -> Value {
        serde_json::from_str(VECTORS).unwrap()
    }

    fn reads() -> [(&'static str, Read); 4] {
        let address = || Address::new(vectors()["address"].as_str().unwrap()).unwrap();
        [
            ("list_accounts", Read::Accounts),
            ("get_account", Read::Account(address())),
            ("usdc_balance", Read::UsdcBalance(address())),
            ("read_policies", Read::Policies(address())),
        ]
    }

    fn line_of(vector: &Value) -> Vec<u8> {
        format!("{}\n", vector.as_str().unwrap()).into_bytes()
    }

    #[test]
    fn asks_exactly_what_the_helper_expects() {
        let vectors = vectors();
        let secret =
            |name: &str| Secret::new(vectors["key"][name].as_str().unwrap().as_bytes().to_vec());
        let key = ApiKeySecret {
            key_id: secret("keyId"),
            key_secret: secret("keySecret"),
        };
        for (name, read) in reads() {
            let expected = line_of(&vectors["questions"][name]);
            assert_eq!(*question(&key, &read).unwrap(), expected, "{name}");
        }
    }

    #[test]
    fn a_key_full_of_escapes_does_not_outgrow_its_buffer() {
        let key = ApiKeySecret {
            key_id: Secret::new(vec![1; 40]),
            key_secret: Secret::new(vec![2; 1_000]),
        };
        let line = question(&key, &reads()[3].1).unwrap();
        assert_eq!(line.capacity(), 256 + 6 * 1_040);
    }

    #[test]
    fn refuses_a_key_that_is_no_text_or_too_long() {
        for key_secret in [vec![0xff], vec![b'a'; MAX_QUESTION_BYTES]] {
            let key = ApiKeySecret {
                key_id: Secret::new(b"id".to_vec()),
                key_secret: Secret::new(key_secret),
            };
            assert_eq!(
                question(&key, &Read::Accounts).unwrap_err(),
                ReadError::Unavailable
            );
        }
    }

    #[test]
    fn understands_every_answer_of_the_helper() {
        let vectors = vectors();
        let answers = &vectors["answers"];
        let [accounts, account, balance, policies] =
            reads().map(|(name, read)| answer(&line_of(&answers[name]), &read).unwrap());
        let address = |text: &str| Address::new(text).unwrap();
        let buyer = Account {
            address: address("0xb1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"),
            name: Some("buyer".into()),
        };
        let unnamed = Account {
            address: address("0x5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e"),
            name: None,
        };
        assert_eq!(accounts, Answer::Accounts(vec![buyer.clone(), unnamed]));
        assert_eq!(account, Answer::Account(buyer));
        assert_eq!(balance, Answer::UsdcBalance(9_007_199_254_740_993));
        assert!(matches!(policies, Answer::Policies(value) if value["project"].is_array()));
        assert_eq!(
            answer(&line_of(&answers["missing"]), &reads()[1].1),
            Err(ReadError::NotFound)
        );
    }

    #[test]
    fn refuses_every_other_answer() {
        let [accounts, account, balance, policies] = reads().map(|(_, read)| read);
        for (text, read) in [
            ("", &accounts),
            ("{\"version\":1,\"ok\":true,\"value\":[]}", &accounts),
            ("{\"version\":2,\"ok\":true,\"value\":[]}\n", &accounts),
            ("{\"version\":1,\"ok\":true}\n", &accounts),
            (
                "{\"version\":1,\"ok\":true,\"value\":[],\"more\":1}\n",
                &accounts,
            ),
            (
                "{\"version\":1,\"ok\":true,\"value\":[],\"code\":\"not_found\"}\n",
                &accounts,
            ),
            (
                "{\"version\":1,\"ok\":true,\"value\":[{\"address\":\"0x1\"}]}\n",
                &accounts,
            ),
            ("{\"version\":1,\"ok\":true,\"value\":[]}\n{}\n", &accounts),
            (
                "{\"version\":1,\"ok\":false,\"code\":\"new_code\"}\n",
                &accounts,
            ),
            // Another account than the one asked for.
            (
                "{\"version\":1,\"ok\":true,\"value\":{\"address\":\"0x5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e\"}}\n",
                &account,
            ),
            ("{\"version\":1,\"ok\":true,\"value\":5}\n", &balance),
            ("{\"version\":1,\"ok\":true,\"value\":\"+5\"}\n", &balance),
            ("{\"version\":1,\"ok\":true,\"value\":\"\"}\n", &balance),
            ("{\"version\":1,\"ok\":true,\"value\":[]}\n", &policies),
        ] {
            assert_eq!(
                answer(text.as_bytes(), read),
                Err(ReadError::Unavailable),
                "{text}"
            );
        }
    }
}
