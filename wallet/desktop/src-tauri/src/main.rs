// No console window next to the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(error) = youknow_wallet_desktop::run() {
        eprintln!("YouKnow Wallet cannot start: {error}");
        std::process::exit(1);
    }
}
