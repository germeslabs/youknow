//! Public values in one canonical form each. The reservation compares them as text, so `0xAB` and `0xab` must not become
//! two different buyers. The formats are those of `wallet/src/contracts/public/values.ts`.

use std::fmt;

use crate::error::{Error, Result};

macro_rules! text_type {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Clone, Debug, PartialEq, Eq, Hash)]
        pub struct $name(String);

        impl $name {
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&self.0)
            }
        }
    };
}

text_type!(
    /// An EVM address in lower case.
    Address
);
text_type!(
    /// 32 bytes in lower-case hex: a nonce or a transaction hash.
    Hash32
);
text_type!(
    /// The id of a prepared order on the market. Without the signature it gives no rights.
    OrderId
);
text_type!(
    /// Random and opaque. It gives no rights by itself: reads also need the profile.
    OperationId
);

fn hex(value: &str, bytes: usize, what: &'static str) -> Result<String> {
    match value.strip_prefix("0x") {
        Some(digits)
            if digits.len() == bytes * 2 && digits.bytes().all(|b| b.is_ascii_hexdigit()) =>
        {
            Ok(value.to_ascii_lowercase())
        }
        _ => Err(Error::InvalidValue(what)),
    }
}

impl Address {
    pub fn parse(value: &str) -> Result<Self> {
        hex(value, 20, "address").map(Self)
    }
}

impl Hash32 {
    pub fn parse(value: &str) -> Result<Self> {
        hex(value, 32, "32-byte value").map(Self)
    }
}

fn is_plain_id(value: &str) -> bool {
    (1..=128).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

impl OrderId {
    pub fn parse(value: &str) -> Result<Self> {
        if is_plain_id(value) {
            Ok(Self(value.to_owned()))
        } else {
            Err(Error::InvalidValue("order id"))
        }
    }
}

/// `ProfileKey` of the service. Every import or change of the address makes a new generation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProfileKey {
    pub installation_id: String,
    pub profile_id: String,
    pub generation: u32,
}

impl ProfileKey {
    pub(crate) fn check(&self) -> Result<()> {
        let valid = is_plain_id(&self.installation_id) && is_plain_id(&self.profile_id);
        if valid {
            Ok(())
        } else {
            Err(Error::InvalidValue("profile"))
        }
    }

    /// A new generation is still the same owner: it must find the purchases made before a reconnect.
    pub(crate) fn is_same_owner(&self, other: &Self) -> bool {
        self.installation_id == other.installation_id && self.profile_id == other.profile_id
    }
}

pub(crate) fn random_hex() -> Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| Error::Random)?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

impl OperationId {
    pub fn parse(value: &str) -> Result<Self> {
        let valid = value.strip_prefix("op_").is_some_and(|digits| {
            digits.len() == 32
                && digits
                    .bytes()
                    .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        });
        if valid {
            Ok(Self(value.to_owned()))
        } else {
            Err(Error::InvalidValue("operation id"))
        }
    }

    pub(crate) fn random() -> Result<Self> {
        Ok(Self(format!("op_{}", random_hex()?)))
    }
}

/// An entry of one deployment of the market, written `{chainId}/{market}/{entryId}`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EntryRef {
    pub(crate) chain_id: i64,
    pub(crate) market: Address,
    pub(crate) entry_id: i64,
}

fn positive(value: &str, max_digits: usize) -> Option<i64> {
    let canonical = value.len() <= max_digits
        && !value.starts_with('0')
        && value.bytes().all(|b| b.is_ascii_digit());
    if canonical { value.parse().ok() } else { None }
}

impl EntryRef {
    pub fn parse(value: &str) -> Result<Self> {
        let mut parts = value.split('/');
        let (Some(chain), Some(market), Some(entry), None) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return Err(Error::InvalidValue("entry reference"));
        };
        let (Some(chain_id), Some(entry_id)) = (positive(chain, 10), positive(entry, 18)) else {
            return Err(Error::InvalidValue("entry reference"));
        };
        Ok(Self {
            chain_id,
            market: Address::parse(market)?,
            entry_id,
        })
    }

    pub fn market(&self) -> &Address {
        &self.market
    }
}

impl fmt::Display for EntryRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}/{}/{}", self.chain_id, self.market, self.entry_id)
    }
}

/// `PurchaseState` of `wallet/src/contracts/public/states.ts`, with the same names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Reserved,
    Checked,
    AwaitingConsent,
    /// Written before the signature is handed to the market. From here on money may move.
    Submitted,
    Queued,
    Sent,
    /// Only the chain can tell what happened.
    PendingVerification,
    /// The purchase is on the chain.
    Verified,
    /// The service stopped it before anything was sent.
    Refused,
    /// The owner, the client or a restart stopped it before anything was sent.
    Cancelled,
    /// The authorization can no longer take money, or the money is back.
    NotCharged,
    /// Money moved without the expected purchase. A person decides, and the entry stays reserved.
    Conflict,
}

impl State {
    pub const ALL: [Self; 12] = [
        Self::Reserved,
        Self::Checked,
        Self::AwaitingConsent,
        Self::Submitted,
        Self::Queued,
        Self::Sent,
        Self::PendingVerification,
        Self::Verified,
        Self::Refused,
        Self::Cancelled,
        Self::NotCharged,
        Self::Conflict,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Reserved => "reserved",
            Self::Checked => "checked",
            Self::AwaitingConsent => "awaiting_consent",
            Self::Submitted => "submitted",
            Self::Queued => "queued",
            Self::Sent => "sent",
            Self::PendingVerification => "pending_verification",
            Self::Verified => "verified",
            Self::Refused => "refused",
            Self::Cancelled => "cancelled",
            Self::NotCharged => "not_charged",
            Self::Conflict => "conflict",
        }
    }

    pub(crate) fn parse(value: &str) -> Result<Self> {
        Self::ALL
            .into_iter()
            .find(|state| state.as_str() == value)
            .ok_or(Error::Corrupt("state"))
    }

    /// Whether a new payment for the same buyer and entry is refused.
    pub fn holds_reservation(self) -> bool {
        !matches!(self, Self::Refused | Self::Cancelled | Self::NotCharged)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_entry_has_one_spelling() {
        let lower = "84532/0xbc998949ca83db2b051a9fe3d9332c66830d9093/7";
        let mixed = EntryRef::parse("84532/0xbc998949Ca83dB2B051a9Fe3d9332C66830D9093/7").unwrap();
        assert_eq!(mixed, EntryRef::parse(lower).unwrap());
        assert_eq!(mixed.to_string(), lower);
        let market = "0xbc998949ca83db2b051a9fe3d9332c66830d9093";
        for wrong in [
            "7",
            "084532/M/7",
            "+1/M/7",
            "84532/M/07",
            "84532/M/0",
            "84532/M/",
            "84532/M/7/1",
            "84532/0x00/7",
        ] {
            assert!(
                EntryRef::parse(&wrong.replace('M', market)).is_err(),
                "{wrong}"
            );
        }
        assert!(EntryRef::parse(&format!("84532/{market}/{}", "9".repeat(18))).is_ok());
        assert!(EntryRef::parse(&format!("84532/{market}/{}", "9".repeat(19))).is_err());
    }

    #[test]
    fn values_have_an_exact_format() {
        assert!(Hash32::parse(&format!("0x{}", "ab".repeat(32))).is_ok());
        // A signature has 65 bytes and does not fit into any field.
        assert!(Hash32::parse(&format!("0x{}", "ab".repeat(65))).is_err());
        assert!(OrderId::parse(&format!("0x{}", "ab".repeat(65))).is_err());
        assert!(Address::parse(&"ab".repeat(20)).is_err());
        assert!(OperationId::parse("op_123").is_err());
    }
}
