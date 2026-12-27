//! What the keeper and the probe of the stand share. See `wallet/tests/isolation/linux/README.md`.
#![cfg(target_os = "linux")]

use sha2::{Digest, Sha256};

pub const NAME: &str = "markets.youknow.WalletStand";
pub const PATH: &str = "/markets/youknow/WalletStand";
pub const ACTION: &str = "markets.youknow.wallet-stand.sign";
pub const MARKER_FILE: &str = "/var/lib/youknow-wallet-stand/marker";
/// The variable that gives the marker to the simulated child of Coinbase.
pub const CHILD_VARIABLE: &str = "YOUKNOW_STAND_MARKER";
/// Every marker starts like this, so the probe knows one when it finds it.
pub const MARKER_START: &str = "youknow-stand-marker-";

/// Shows that somebody had the marker and this very order. Not a real signature.
pub fn simulated_signature(marker: &str, order: &str) -> String {
    let hash = Sha256::digest(format!("{marker}\n{order}"));
    hash.iter().map(|byte| format!("{byte:02x}")).collect()
}
