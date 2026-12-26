//! Shows that the identity of a packaged app does not keep a secret from other programs of the user, even when the app runs
//! in an AppContainer: a usual program reads its file and its credential locker.

#[cfg(not(windows))]
fn main() {}

#[cfg(windows)]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::current_exe()?.ends_with("packaged.exe") {
        return stand::app();
    }
    if std::env::var_os("GITHUB_ACTIONS").is_none() {
        println!("Skipped: it installs an app, so it runs only on a build server.");
        return Ok(());
    }
    let folder = tempfile::tempdir()?;
    let result = stand::outside(folder.path());
    // Before the folder goes, because the package lives in it.
    let removed = stand::script(&["-Remove"]);
    result?;
    removed.map(drop)
}

#[cfg(windows)]
mod stand {
    use std::error::Error;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::thread;
    use std::time::Duration;

    use windows::Security::Credentials::{PasswordCredential, PasswordVault};
    use windows::core::h;

    const MARKER: &str = "yk-marker-of-the-app";
    const SOURCE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/app-container");

    /// Runs inside the AppContainer.
    pub fn app() -> Result<(), Box<dyn Error>> {
        let folder = PathBuf::from(std::env::var("LOCALAPPDATA")?);
        let stored = PasswordCredential::CreatePasswordCredential(
            h!("youknow-isolation-stand"),
            h!("buyer"),
            &MARKER.into(),
        )
        .and_then(|credential| PasswordVault::new()?.Add(&credential));
        fs::write(folder.join("vault.txt"), format!("{stored:?}"))?;
        // Outside of its own folder the container has no rights. This proves that the app really runs in one.
        let profile = PathBuf::from(std::env::var("USERPROFILE")?);
        let escaped = fs::write(profile.join("youknow-escaped.txt"), "").is_ok();
        fs::write(folder.join("escaped.txt"), escaped.to_string())?;
        fs::write(folder.join("marker.part"), MARKER)?;
        fs::rename(folder.join("marker.part"), folder.join("marker.txt"))?;
        Ok(())
    }

    pub fn outside(folder: &Path) -> Result<(), Box<dyn Error>> {
        fs::copy(std::env::current_exe()?, folder.join("packaged.exe"))?;
        fs::copy(
            Path::new(SOURCE).join("AppxManifest.xml"),
            folder.join("AppxManifest.xml"),
        )?;
        let family = script(&["-Folder", folder.to_str().ok_or("a path that is not text")?])?;
        let data = PathBuf::from(std::env::var("LOCALAPPDATA")?)
            .join("Packages")
            .join(family.lines().last().unwrap_or_default().trim())
            .join("AC");
        for _ in 0..150 {
            if data.join("marker.txt").exists() {
                break;
            }
            thread::sleep(Duration::from_millis(200));
        }
        let marker = fs::read_to_string(data.join("marker.txt"))?;
        println!("app-container file {}", outcome(marker == MARKER));
        println!(
            "the app stored its credential: {}",
            fs::read_to_string(data.join("vault.txt"))?
        );
        let escaped = fs::read_to_string(data.join("escaped.txt"))?;
        println!("the app could leave its container: {escaped}");
        assert_eq!(escaped, "false", "the app did not run in a container");

        let resource = h!("youknow-isolation-stand");
        let documented = PasswordVault::new()?.FindAllByResource(resource);
        println!(
            "PasswordVault answers a usual program: {:?}",
            documented.map(|all| all.Size())
        );
        let passwords = locker::passwords_of("youknow-isolation-stand")?;
        let is_reached = passwords.iter().any(|password| password == MARKER);
        println!(
            "app-container locker: {} found, marker {is_reached}",
            passwords.len()
        );
        assert!(marker == MARKER && is_reached);
        Ok(())
    }

    fn outcome(is_reached: bool) -> &'static str {
        if is_reached { "reached" } else { "wrong-value" }
    }

    pub fn script(arguments: &[&str]) -> Result<String, Box<dyn Error>> {
        let outcome = Command::new("powershell.exe")
            .env_remove("PSModulePath")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(Path::new(SOURCE).join("run.ps1"))
            .args(arguments)
            .output()?;
        if outcome.status.success() {
            Ok(String::from_utf8(outcome.stdout)?)
        } else {
            Err(String::from_utf8_lossy(&outcome.stderr).into())
        }
    }

    /// The locker below `PasswordVault`. Its functions have no documentation, but every program can call them.
    #[allow(unsafe_code)]
    mod locker {
        use std::ffi::c_void;
        use std::ptr;

        use windows::core::{GUID, PCWSTR, PWSTR};

        const WEB_CREDENTIALS: GUID = GUID::from_u128(0x4bf4c442_9b8a_41a0_b380_dd4a704ddb28);
        const STRING: u32 = 7;

        #[repr(C)]
        struct Element {
            id: u32,
            unused: u32,
            kind: u32,
            also_unused: u32,
            text: PWSTR,
        }

        #[repr(C)]
        struct Item {
            schema: GUID,
            name: PCWSTR,
            resource: *const Element,
            identity: *const Element,
            password: *const Element,
            package: *const Element,
            modified: u64,
            flags: u32,
            property_count: u32,
            properties: *const c_void,
        }

        #[link(name = "vaultcli", kind = "raw-dylib")]
        unsafe extern "system" {
            fn VaultOpenVault(id: *const GUID, flags: u32, vault: *mut *mut c_void) -> u32;
            fn VaultEnumerateItems(
                vault: *mut c_void,
                flags: u32,
                count: *mut u32,
                items: *mut *mut Item,
            ) -> u32;
            fn VaultGetItem(
                vault: *mut c_void,
                schema: *const GUID,
                resource: *const Element,
                identity: *const Element,
                package: *const Element,
                window: *mut c_void,
                flags: u32,
                item: *mut *mut Item,
            ) -> u32;
        }

        /// The memory of the items is not freed: the test ends right after it.
        pub fn passwords_of(resource: &str) -> Result<Vec<String>, String> {
            let ok = |step: &str, code: u32| match code {
                0 => Ok(()),
                _ => Err(format!("{step}: {code:#x}")),
            };
            let mut passwords = Vec::new();
            // SAFETY: the pointers are valid for the calls, the structures are those of 64-bit Windows since version 8, and
            // the items stay alive because nobody frees them.
            unsafe {
                let mut vault = ptr::null_mut();
                ok("open", VaultOpenVault(&WEB_CREDENTIALS, 0, &raw mut vault))?;
                let (mut count, mut items) = (0, ptr::null_mut::<Item>());
                ok(
                    "enumerate",
                    VaultEnumerateItems(vault, 512, &raw mut count, &raw mut items),
                )?;
                println!("the locker lists {count} items");
                for index in 0..count as usize {
                    let item = &*items.add(index);
                    if text(item.resource).as_deref() != Some(resource) {
                        continue;
                    }
                    println!("the item belongs to a package: {}", !item.package.is_null());
                    let mut full = ptr::null_mut::<Item>();
                    let answer = VaultGetItem(
                        vault,
                        &item.schema,
                        item.resource,
                        item.identity,
                        item.package,
                        ptr::null_mut(),
                        0,
                        &raw mut full,
                    );
                    println!("reading it answers {answer:#x}");
                    if answer == 0 {
                        passwords.extend(text((*full).password));
                    }
                }
            }
            Ok(passwords)
        }

        unsafe fn text(element: *const Element) -> Option<String> {
            // SAFETY: the caller passes an element of a live item, or null.
            unsafe {
                let element = element.as_ref()?;
                if element.kind == STRING {
                    element.text.to_string().ok()
                } else {
                    None
                }
            }
        }
    }
}
