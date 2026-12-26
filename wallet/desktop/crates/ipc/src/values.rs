//! The formats of `wallet/src/contracts/public/values.ts`. A value of these types is always well formed.

use serde::{Deserialize, Serialize};

macro_rules! text_value {
    ($(#[$doc:meta])* $name:ident, $check:expr) => {
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);

        impl $name {
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
        impl TryFrom<String> for $name {
            type Error = &'static str;
            fn try_from(text: String) -> Result<Self, Self::Error> {
                let check: fn(&str) -> bool = $check;
                // Without the text itself, which may hold anything.
                if check(&text) { Ok(Self(text)) } else { Err(concat!("not a ", stringify!($name))) }
            }
        }
        impl From<$name> for String {
            fn from(value: $name) -> Self {
                value.0
            }
        }
    };
}

text_value!(
    /// 32 hexadecimal digits.
    RequestId,
    |text| is_lower_hex(text, 32)
);
text_value!(
    /// Good only on the connection that got it. It is not a password: the process itself is verified.
    Session,
    |text| is_lower_hex(text, 64)
);
text_value!(
    /// Of an installation or a profile.
    Name,
    |text| (1..=64).contains(&text.len())
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
);
text_value!(OperationId, |text| {
    text.strip_prefix("op_")
        .is_some_and(|rest| is_lower_hex(rest, 32))
});
text_value!(Address, |text| is_0x_hex(text, 40));
text_value!(Hash32, |text| is_0x_hex(text, 64));
text_value!(
    /// `{chainId}/{market}/{number}`.
    Reference,
    |text| {
        let parts: Vec<_> = text.split('/').collect();
        let [chain, market, number] = parts[..] else {
            return false;
        };
        is_positive(chain, 10) && is_0x_hex(market, 40) && is_positive(number, 18)
    }
);
text_value!(
    /// USDC base units, 6 decimals. Text, because a JSON number could lose digits.
    Usdc,
    |text| text == "0" || is_positive(text, 39)
);
text_value!(PositiveUsdc, |text| is_positive(text, 39));

fn is_lower_hex(text: &str, length: usize) -> bool {
    text.len() == length
        && text
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}
fn is_0x_hex(text: &str, length: usize) -> bool {
    text.strip_prefix("0x")
        .is_some_and(|rest| rest.len() == length && rest.bytes().all(|b| b.is_ascii_hexdigit()))
}
fn is_positive(text: &str, digits: usize) -> bool {
    (1..=digits).contains(&text.len())
        && !text.starts_with('0')
        && text.bytes().all(|byte| byte.is_ascii_digit())
}

/// Random bytes of the system as hexadecimal text.
fn random_hex<const BYTES: usize>() -> String {
    let mut bytes = [0; BYTES];
    getrandom::fill(&mut bytes).expect("the system has random numbers");
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
impl Session {
    pub fn random() -> Self {
        Self(random_hex::<32>())
    }
}
impl Name {
    pub fn random() -> Self {
        Self(random_hex::<16>())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn accepts<T: TryFrom<String>>(text: &str) -> bool {
        T::try_from(text.to_owned()).is_ok()
    }

    #[test]
    fn accepts_only_exact_formats() {
        let market = format!("0x{}", "aB".repeat(20));
        assert!(accepts::<Reference>(&format!("84532/{market}/7")));
        for wrong in [
            format!("084532/{market}/7"),
            format!("84532/{market}/0"),
            format!("84532/{market}/7/"),
            format!("84532/{market}/7\n"),
            format!("84532/{}/7", &market[2..]),
        ] {
            assert!(!accepts::<Reference>(&wrong), "{wrong}");
        }
        assert!(accepts::<Usdc>("0"));
        assert!(accepts::<PositiveUsdc>(&"9".repeat(39)));
        for wrong in ["0", "01", "-1", "1.0", "1e6", "", "٣", &"9".repeat(40)] {
            assert!(!accepts::<PositiveUsdc>(wrong), "{wrong}");
        }
        assert!(accepts::<OperationId>(&format!("op_{}", "0a".repeat(16))));
        assert!(!accepts::<OperationId>(&format!("op_{}", "0A".repeat(16))));
        assert!(!accepts::<Name>("../run"));
        assert!(accepts::<Name>(Name::random().as_str()));
        assert!(accepts::<Session>(Session::random().as_str()));
    }
}
