use std::fmt;

use subtle::ConstantTimeEq;
use zeroize::Zeroizing;

/// Bytes that are cleared when dropped. There is no `Clone`, `Display` or serialization on purpose.
pub struct Secret(Zeroizing<Vec<u8>>);

impl Secret {
    pub fn new(bytes: Vec<u8>) -> Self {
        Self(Zeroizing::new(bytes))
    }

    /// The only way to the content. Never pass the result to a log, a window or an error.
    pub fn expose(&self) -> &[u8] {
        &self.0
    }

    pub(crate) fn is_same(&self, other: &Self) -> bool {
        self.0.ct_eq(&other.0).into()
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Secret(hidden)")
    }
}

/// Enough to read accounts, balances and policies, but not to sign.
#[derive(Debug)]
pub struct ApiKeySecret {
    pub key_id: Secret,
    pub key_secret: Secret,
}

/// The complete set. Only [`crate::parse`] and the vault make it, so its parts have always been checked.
#[derive(Debug)]
pub struct BuyerSecrets {
    pub(crate) api_key: ApiKeySecret,
    pub(crate) wallet_secret: Secret,
}

impl BuyerSecrets {
    pub fn api_key(&self) -> &ApiKeySecret {
        &self.api_key
    }

    pub fn wallet_secret(&self) -> &Secret {
        &self.wallet_secret
    }
}
