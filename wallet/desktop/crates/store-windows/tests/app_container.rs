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

        let found = PasswordVault::new()?.Retrieve(h!("youknow-isolation-stand"), h!("buyer"))?;
        found.RetrievePassword()?;
        let password = found.Password()?.to_string();
        println!("app-container locker {}", outcome(password == MARKER));
        assert!(marker == MARKER && password == MARKER);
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
}
