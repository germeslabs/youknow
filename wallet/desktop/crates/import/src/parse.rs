//! Turns the content of the selected files into a complete, checked set of credentials.
//!
//! Two inputs are supported: the key file and the Wallet Secret file of the CDP Portal, or one buyer file with three
//! lines. The field names and the shapes of the keys are those that `@coinbase/cdp-cli` 2.0.182 reads. Whether both parts
//! belong to one project, and what the key may do, cannot be seen in a file. That is checked with Coinbase later.

use base64ct::{Base64, Encoding};
use ed25519_dalek::SigningKey;
use p256::SecretKey;
use p256::pkcs8::DecodePrivateKey;
use thiserror::Error;
use zeroize::Zeroizing;

use crate::json;
use crate::source::MAX_FILE_BYTES;
use crate::{ApiKeySecret, BuyerSecrets, Secret};

/// Shown to the owner in the desktop window. An agent only learns that the wallet is not configured.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum ImportError {
    #[error("the file is too large for a key file")]
    TooLarge,
    #[error("the file is not plain UTF-8 text")]
    Encoding,
    #[error("the file does not have the expected format")]
    Format,
    #[error("the file has the same field twice")]
    DuplicateField,
    #[error("the file has a field that does not belong there")]
    UnknownField,
    #[error("a field is missing or empty")]
    MissingField,
    #[error("the API key ID has an unknown format")]
    KeyId,
    #[error("the API key secret is damaged or is not an API key secret")]
    KeySecret,
    #[error("the Wallet Secret is damaged or is not a Wallet Secret")]
    WalletSecret,
    #[error("the two credentials are in each other's place")]
    Swapped,
    #[error("this looks like a wallet private key or a recovery phrase, which YouKnow never needs")]
    WalletKeyOrPhrase,
}

type Parsed<T> = Result<T, ImportError>;

/// Whether the Wallet Secret has to come from a second file. The parser decides later whether the file is valid.
pub fn is_portal_key_file(file: &Secret) -> bool {
    file.expose().trim_ascii_start().starts_with(b"{")
}

/// The two files that the CDP Portal gives for a buyer project.
pub fn portal_files(key_file: &Secret, wallet_secret_file: &Secret) -> Parsed<BuyerSecrets> {
    let key_text = text_of(key_file)?;
    let wallet_text = text_of(wallet_secret_file)?;
    if wallet_text.trim_start().starts_with('{') && !key_text.trim_start().starts_with('{') {
        return Err(ImportError::Swapped);
    }
    refuse_wallet_key(key_text)?;
    let api_key = portal_key(key_text)?;
    Ok(BuyerSecrets {
        api_key,
        wallet_secret: wallet_secret(one_line(wallet_text))?,
    })
}

/// One file with exactly `CDP_KEY_ID`, `CDP_KEY_SECRET` and `CDP_WALLET_SECRET`, each as `NAME=value` on its own line.
/// It is not a shell file: quotes, `export`, comments and substitutions are refused, not interpreted.
pub fn buyer_file(file: &Secret) -> Parsed<BuyerSecrets> {
    let text = text_of(file)?;
    refuse_wallet_key(text)?;
    let (mut key_id, mut key_secret, mut wallet) = (None, None, None);
    for line in text.split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if line.is_empty() {
            continue;
        }
        let (name, value) = line.split_once('=').ok_or(ImportError::Format)?;
        let slot = match name {
            "CDP_KEY_ID" => &mut key_id,
            "CDP_KEY_SECRET" => &mut key_secret,
            "CDP_WALLET_SECRET" => &mut wallet,
            _ => return Err(ImportError::UnknownField),
        };
        if slot.replace(value).is_some() {
            return Err(ImportError::DuplicateField);
        }
    }
    let api_key = ApiKeySecret {
        key_id: self::key_id(present(key_id)?)?,
        key_secret: self::key_secret(present(key_secret)?)?,
    };
    Ok(BuyerSecrets {
        api_key,
        wallet_secret: wallet_secret(present(wallet)?)?,
    })
}

/// The Portal and older tools use different names for the same two fields. One of each, and nothing else.
fn portal_key(text: &str) -> Parsed<ApiKeySecret> {
    let (mut id, mut secret) = (None, None);
    for (name, value) in json::string_fields(text).map_err(|_| ImportError::Format)? {
        let slot = match name.expose() {
            b"id" | b"name" => &mut id,
            b"privateKey" | b"secret" => &mut secret,
            _ => return Err(ImportError::UnknownField),
        };
        if slot.replace(value).is_some() {
            return Err(ImportError::DuplicateField);
        }
    }
    let id = id.ok_or(ImportError::MissingField)?;
    let secret = secret.ok_or(ImportError::MissingField)?;
    Ok(ApiKeySecret {
        key_id: key_id(present(Some(text_of(&id)?))?)?,
        key_secret: key_secret(present(Some(text_of(&secret)?))?)?,
    })
}

fn present(value: Option<&str>) -> Parsed<&str> {
    value
        .filter(|value| !value.is_empty())
        .ok_or(ImportError::MissingField)
}

fn text_of(bytes: &Secret) -> Parsed<&str> {
    let bytes = bytes.expose();
    if bytes.len() > MAX_FILE_BYTES {
        return Err(ImportError::TooLarge);
    }
    let text = std::str::from_utf8(bytes).map_err(|_| ImportError::Encoding)?;
    // A byte order mark or a zero byte means that another program could read other text from the same bytes.
    if text.contains(['\u{feff}', '\0']) {
        Err(ImportError::Encoding)
    } else {
        Ok(text)
    }
}

/// An editor often adds one line break at the end. Any other space would mean that the value was cut or joined.
fn one_line(text: &str) -> &str {
    let text = text.strip_suffix('\n').unwrap_or(text);
    text.strip_suffix('\r').unwrap_or(text)
}

fn key_id(value: &str) -> Parsed<Secret> {
    let is_valid = match value.strip_prefix("organizations/") {
        Some(rest) => rest
            .split_once("/apiKeys/")
            .is_some_and(|(owner, key)| is_uuid(owner) && is_uuid(key)),
        None => is_uuid(value),
    };
    if is_valid {
        Ok(secret(value))
    } else {
        Err(ImportError::KeyId)
    }
}

fn is_uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

/// Either an Ed25519 key, whose 64 bytes are the seed and the public key, or an older ECDSA key as PEM.
fn key_secret(value: &str) -> Parsed<Secret> {
    refuse_wallet_key(value)?;
    if value.starts_with("-----BEGIN") {
        return match SecretKey::from_sec1_pem(value) {
            Ok(_) => Ok(secret(value)),
            Err(_) => Err(ImportError::KeySecret),
        };
    }
    let bytes = decode(value).ok_or(ImportError::KeySecret)?;
    if is_wallet_secret(&bytes) {
        return Err(ImportError::Swapped);
    }
    if is_key_pair(&bytes) {
        Ok(secret(value))
    } else {
        Err(ImportError::KeySecret)
    }
}

fn wallet_secret(value: &str) -> Parsed<Secret> {
    if value.is_empty() {
        return Err(ImportError::MissingField);
    }
    refuse_wallet_key(value)?;
    let bytes = decode(value).ok_or(ImportError::WalletSecret)?;
    if is_wallet_secret(&bytes) {
        Ok(secret(value))
    } else if is_key_pair(&bytes) {
        Err(ImportError::Swapped)
    } else {
        Err(ImportError::WalletSecret)
    }
}

/// PKCS#8 on the P-256 curve. The key of an Ethereum address is on another curve and does not pass.
fn is_wallet_secret(bytes: &[u8]) -> bool {
    SecretKey::from_pkcs8_der(bytes).is_ok()
}

/// The public half has to belong to the private one, which also finds a damaged copy.
fn is_key_pair(bytes: &[u8]) -> bool {
    <&[u8; 64]>::try_from(bytes).is_ok_and(|pair| SigningKey::from_keypair_bytes(pair).is_ok())
}

/// Standard alphabet with padding, no spaces, one spelling for one value.
fn decode(value: &str) -> Option<Zeroizing<Vec<u8>>> {
    Base64::decode_vec(value).ok().map(Zeroizing::new)
}

/// Tells the owner plainly that the wrong thing was selected, instead of calling it damaged.
fn refuse_wallet_key(text: &str) -> Parsed<()> {
    let text = text.trim();
    let digits = text.strip_prefix("0x").unwrap_or(text);
    let is_key = digits.len() == 64 && digits.bytes().all(|byte| byte.is_ascii_hexdigit());
    let is_phrase = text.split_whitespace().count() >= 12
        && text
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_whitespace());
    if is_key || is_phrase {
        Err(ImportError::WalletKeyOrPhrase)
    } else {
        Ok(())
    }
}

fn secret(value: &str) -> Secret {
    Secret::new(value.as_bytes().to_vec())
}
