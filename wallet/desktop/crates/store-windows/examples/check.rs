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
        ["hello-key"] => match check::hello_key() {
            Ok(digest) => println!("the key gives {digest}"),
            Err(error) => println!("refused: {error}"),
        },
        ["hello-key-delete"] => println!("deleted: {:?}", check::delete_hello_key()),
        _ => eprintln!(
            "Use: import, read, watch or erase with a profile name, or owner, hello-key, hello-key-delete"
        ),
    }
}

#[cfg(windows)]
mod check {
    use std::thread;
    use std::time::{Duration, Instant};

    use windows::Security::Credentials::{
        KeyCredentialCreationOption, KeyCredentialManager, KeyCredentialStatus,
    };
    use windows::Security::Cryptography::Core::{HashAlgorithmNames, HashAlgorithmProvider};
    use windows::Security::Cryptography::CryptographicBuffer;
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
        let answer = result.map_err(|error| error.to_string());
        println!("desktop: {:?}, same set: {answer:?}", session::current());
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

    const HELLO_KEY: &str = "youknow-check-by-hand";

    /// Signs one fixed text with a key of Windows Hello and prints a hash of the signature. The same hash from another
    /// program means that this program could decrypt a secret wrapped with the key, after one confirmation of the owner.
    pub fn hello_key() -> windows::core::Result<String> {
        if !KeyCredentialManager::IsSupportedAsync()?.join()? {
            return Ok("nothing: Windows Hello is not set up".to_owned());
        }
        let name = HELLO_KEY.into();
        let mut found = KeyCredentialManager::OpenAsync(&name)?.join()?;
        if found.Status()? == KeyCredentialStatus::NotFound {
            println!("There is no key yet, so this program creates it.");
            let option = KeyCredentialCreationOption::FailIfExists;
            found = KeyCredentialManager::RequestCreateAsync(&name, option)?.join()?;
        } else {
            println!("The key was there already.");
        }
        if found.Status()? != KeyCredentialStatus::Success {
            return Ok(format!("nothing: {:?}", found.Status()?));
        }
        let text = CryptographicBuffer::CreateFromByteArray(b"fixed text")?;
        let signed = found.Credential()?.RequestSignAsync(&text)?.join()?;
        if signed.Status()? != KeyCredentialStatus::Success {
            return Ok(format!("nothing: {:?}", signed.Status()?));
        }
        let hash = HashAlgorithmProvider::OpenAlgorithm(&HashAlgorithmNames::Sha256()?)?;
        let digest = hash.HashData(&signed.Result()?)?;
        Ok(CryptographicBuffer::EncodeToHexString(&digest)?.to_string())
    }

    pub fn delete_hello_key() -> windows::core::Result<()> {
        KeyCredentialManager::DeleteAsync(&HELLO_KEY.into())?.join()
    }
}
