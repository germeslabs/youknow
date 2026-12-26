use serde_json::Value;

const NAMES: [&str; 4] = ["keysecret", "keyid", "walletsecret", "privatekey"];

/// The twin of `hasCredential` in `wallet/src/ipc/host/protocol.ts`: a second net for the messages of the CLI, whose
/// form is free. It knows names and the PEM form, not every secret.
pub fn has_credential(value: &Value) -> bool {
    match value {
        Value::String(text) => is_in_text(text),
        Value::Array(items) => items.iter().any(has_credential),
        Value::Object(fields) => fields.iter().any(|(name, inner)| {
            inner.as_str().is_some_and(|text| !text.is_empty()) && is_name(name)
                || has_credential(inner)
        }),
        _ => false,
    }
}

fn is_name(name: &str) -> bool {
    let name = name.to_ascii_lowercase().replace('_', "");
    let name = name.strip_prefix("cdp").unwrap_or(&name);
    NAMES.contains(&name.strip_prefix("api").unwrap_or(name))
}

/// Also finds JSON inside a text, however often it was quoted.
fn is_in_text(text: &str) -> bool {
    let text = text.replace('\\', "");
    let has_pem = text.split("-----BEGIN ").skip(1).any(|rest| {
        rest.split("-----")
            .next()
            .unwrap_or(rest)
            .contains("PRIVATE KEY")
    });
    let parts: Vec<_> = text.split('"').collect();
    has_pem
        || parts
            .windows(3)
            .any(|part| is_name(part[0]) && part[1].trim() == ":" && !part[2].is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_what_typescript_finds() {
        for found in [
            json!({ "nested": [{ "wallet_secret": "x" }] }),
            json!({ "cdp_api_key_id": "x" }),
            json!("-----BEGIN EC PRIVATE KEY-----"),
            json!({ "text": "{\"a\":\"{\\\"privateKey\\\" : \\\"x\\\"}\"}" }),
        ] {
            assert!(has_credential(&found), "{found}");
        }
        for fine in [
            json!({ "properties": { "privateKey": { "type": "string" } } }),
            json!({ "walletSecret": "" }),
            json!("set your walletSecret first"),
        ] {
            assert!(!has_credential(&fine), "{fine}");
        }
    }
}
