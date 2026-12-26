//! The formats of `wallet/src/contracts/public/values.ts`. Hexadecimal text is kept in lowercase, so that two spellings
//! of one address are equal.

use serde::{Deserialize, Serialize};
use std::fmt;

macro_rules! hex_value {
    ($(#[$doc:meta])* $name:ident, $prefix:expr, $digits:expr) => {
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
        #[serde(try_from = "String")]
        pub struct $name(String);

        impl $name {
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
        impl TryFrom<String> for $name {
            type Error = &'static str;
            fn try_from(text: String) -> Result<Self, Self::Error> {
                match text.strip_prefix($prefix) {
                    Some(rest)
                        if rest.len() == $digits && rest.bytes().all(|b| b.is_ascii_hexdigit()) =>
                    {
                        Ok(Self(text.to_ascii_lowercase()))
                    }
                    // Without the text itself, which may hold anything.
                    _ => Err(concat!("not a ", stringify!($name))),
                }
            }
        }
        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&self.0)
            }
        }
    };
}

hex_value!(Address, "0x", 40);
hex_value!(Hash32, "0x", 64);
hex_value!(
    /// Made by the Wallet Service. Knowing it gives no rights.
    RequestId,
    "",
    32
);

macro_rules! decimal_value {
    ($(#[$doc:meta])* $name:ident, $inner:ty) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
        #[serde(try_from = "String")]
        pub struct $name(pub $inner);

        impl TryFrom<String> for $name {
            type Error = &'static str;
            fn try_from(text: String) -> Result<Self, Self::Error> {
                parse_decimal(&text).map(Self).ok_or(concat!("not a ", stringify!($name)))
            }
        }
        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                self.0.fmt(f)
            }
        }
    };
}

decimal_value!(
    /// USDC base units, 6 decimals.
    Amount,
    u128
);
decimal_value!(
    /// An id or a time in Unix seconds.
    Number,
    u64
);

/// One number has one spelling: no sign, no leading zero.
fn parse_decimal<T: std::str::FromStr>(text: &str) -> Option<T> {
    let is_canonical = text == "0"
        || (!text.starts_with('0') && !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit()));
    is_canonical.then(|| text.parse().ok()).flatten()
}

impl Amount {
    /// `50000` is `0.05 USDC`. Never rounded.
    pub fn as_usdc(self) -> String {
        let (whole, rest) = (self.0 / 1_000_000, self.0 % 1_000_000);
        if rest == 0 {
            return format!("{whole} USDC");
        }
        let decimals = format!("{rest:06}");
        format!("{whole}.{} USDC", decimals.trim_end_matches('0'))
    }
}

/// `{chainId}/{market}/{number}`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(try_from = "String")]
pub struct Reference {
    pub chain_id: u64,
    pub market: Address,
    pub id: u64,
}

impl TryFrom<String> for Reference {
    type Error = &'static str;
    fn try_from(text: String) -> Result<Self, Self::Error> {
        let wrong = "not a Reference";
        let parts: Vec<_> = text.split('/').collect();
        let [chain, market, number] = parts[..] else {
            return Err(wrong);
        };
        let positive = |text: &str, digits: usize| {
            parse_decimal::<u64>(text).filter(|&number| number > 0 && text.len() <= digits)
        };
        Ok(Self {
            chain_id: positive(chain, 10).ok_or(wrong)?,
            market: Address::try_from(market.to_owned()).map_err(|_| wrong)?,
            id: positive(number, 18).ok_or(wrong)?,
        })
    }
}
