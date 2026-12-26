//! Checks by hand what a build server cannot: a restart, a locked desktop and Windows Hello. Only with made-up credentials.
//! The steps are in `docs/specs/wallet/w07-windows.md`.

#[cfg(not(windows))]
fn main() {
    eprintln!("This check is for Windows.");
}

#[cfg(windows)]
fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    match arguments
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["import", profile] => check::import(profile),
        ["read", profile] => check::read(profile),
        ["watch", profile] => check::watch(profile),
        ["erase", profile] => check::erase(profile),
        ["owner"] => check::owner(),
        _ => eprintln!("Use: import, read, watch or erase with a profile name, or owner"),
    }
}

#[cfg(windows)]
mod check {
    use std::thread;
    use std::time::{Duration, Instant};

    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    use youknow_wallet_import::store::ProfileScope;
    use youknow_wallet_import::testing::{Marker, address};
    use youknow_wallet_import::vault::Vault;
    use youknow_wallet_store_windows::owner::{self, OwnerRequest};
    use youknow_wallet_store_windows::{WindowsStore, session};

    fn vault(profile: &str) -> Vault<WindowsStore> {
        let scope = ProfileScope::new("check-by-hand", profile)
            .expect("a profile name has lowercase letters, digits and hyphens");
        Vault::new(WindowsStore::new(), scope)
    }

    pub fn import(profile: &str) {
        let mut vault = vault(profile);
        let result = vault
            .stage(&Marker::new(1).secrets())
            .and_then(|generation| vault.commit(generation, address('a')));
        println!("import: {result:?}");
    }

    pub fn read(profile: &str) {
        let mut vault = vault(profile);
        let result = vault.reopen().and_then(|status| {
            let generation = status.active.map_or(0, |active| active.generation);
            vault.with_buyer_secrets(generation, |secrets| Marker::new(1).is_same(secrets))
        });
        let code = result.map_err(|error| error.code());
        println!("desktop: {:?}, same set: {code:?}", session::current());
    }

    pub fn watch(profile: &str) {
        println!("Lock the desktop with Win+L, wait 10 seconds and unlock it.");
        for _ in 0..30 {
            read(profile);
            thread::sleep(Duration::from_secs(1));
        }
    }

    pub fn erase(profile: &str) {
        println!("erase: {:?}", vault(profile).erase());
    }

    #[allow(unsafe_code)]
    pub fn owner() {
        // SAFETY: the function has no conditions.
        let window = unsafe { GetForegroundWindow() }.0 as isize;
        let request = OwnerRequest {
            request_id: "check".to_owned(),
            generation: 1,
            text: "Check by hand. Nothing is paid or signed.".to_owned(),
            deadline: Instant::now() + Duration::from_secs(30),
        };
        match owner::verify(window, &request, || false) {
            Ok(presence) => {
                let allows = presence.allows("check", 1, Instant::now());
                println!("verified, good for this request: {allows}");
            }
            Err(refusal) => println!("refused: {}", refusal.code()),
        }
    }
}
