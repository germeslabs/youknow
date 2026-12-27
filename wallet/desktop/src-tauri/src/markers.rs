//! The build that takes made-up keys, only for `wallet/tests/markers/`. The import, the credential store, the wallet
//! service, the page and the start of the Coinbase CLI are those of the app. Different are only the two things that a
//! test cannot use: the file window of the system, and Coinbase. On macOS also the keychain, which an app without the
//! signature of a team does not have.

use crate::SystemDialogs;
use std::{
    io::{Error, Result},
    path::{Path, PathBuf},
    pin::Pin,
};
use tauri::Runtime;
use youknow_wallet_coinbase::{Cli, Release};
use youknow_wallet_import::native::{Dialogs, Wanted};

/// The title of the window. The tests of the packages look for these words in every program that is given to people.
pub const NOTICE: &str = "YouKnow Wallet TEST BUILD FOR MADE-UP KEYS";

/// The folder of the test, with everything that this build may take.
const FOLDER: &str = "YOUKNOW_WALLET_MARKERS";

/// Nobody can use this build as a wallet: without the folder of the test it does not start.
pub fn announce() -> Result<()> {
    eprintln!("{NOTICE}");
    match folder() {
        Some(_) => Ok(()),
        None => Err(Error::other(format!("{FOLDER} has to name a folder"))),
    }
}

fn folder() -> Option<PathBuf> {
    let folder = PathBuf::from(std::env::var_os(FOLDER)?);
    folder.canonicalize().ok().filter(|path| path.is_dir())
}

/// In place of the owner who chooses a file. Messages are still windows of the system.
pub struct MarkerDialogs<R: Runtime>(pub SystemDialogs<R>);

impl<R: Runtime> Dialogs for MarkerDialogs<R> {
    fn choose(&self, wanted: Wanted) -> Pin<Box<dyn Future<Output = Option<PathBuf>> + Send + '_>> {
        let name = match wanted {
            Wanted::KeyFile => "choose-key-file",
            Wanted::WalletSecretFile => "choose-wallet-secret-file",
        };
        Box::pin(async move { chosen(&folder()?, name) })
    }
    fn tell(&self, text: String) {
        self.0.tell(text);
    }
}

/// The file `name` has the path of the key file. It has to be in the folder of the test, so that a real one of the
/// developer cannot come in by mistake. No such file is a window that the owner closes.
fn chosen(folder: &Path, name: &str) -> Option<PathBuf> {
    let path = std::fs::read_to_string(folder.join(name)).ok()?;
    let is_inside = Path::new(&path).canonicalize().ok()?.starts_with(folder);
    is_inside.then(|| path.into())
}

/// Starts a script of the test with the made-up keys, exactly as the app starts the Coinbase CLI. Nothing goes to Coinbase.
pub fn coinbase_stand_in(cli: Cli) -> Cli {
    // An empty list of files is refused at every start, and so is a package that is not there.
    let missing = Release {
        version: String::new(),
        files: Default::default(),
    };
    let package = folder().unwrap_or_default().join("cdp-cli");
    let release = std::fs::read(package.join("release.json"))
        .ok()
        .and_then(|text| serde_json::from_slice(&text).ok());
    Cli {
        package,
        release: release.unwrap_or(missing),
        ..cli
    }
}

/// A keychain in a file, which the test makes and opens. Only a signed app has the one of a release.
#[cfg(target_os = "macos")]
pub fn system_store() -> youknow_wallet_store_macos::keychain::Keychain {
    let file = folder().unwrap_or_default().join("made-up.keychain-db");
    youknow_wallet_store_macos::keychain::Keychain::file(&file)
        .expect("the test has made a keychain")
}

#[cfg(test)]
mod tests {
    use super::chosen;

    #[test]
    fn takes_no_file_from_outside_the_folder_of_the_test() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().canonicalize().unwrap();
        let foreign = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(root.join("own"), "").unwrap();
        let choose = |path: &std::path::Path| {
            std::fs::write(root.join("choose"), path.to_str().unwrap()).unwrap();
            chosen(&root, "choose")
        };
        assert_eq!(choose(&root.join("own")), Some(root.join("own")));
        assert_eq!(choose(foreign.path()), None);
        assert_eq!(choose(&root.join("missing")), None);
        assert_eq!(chosen(&root, "not-chosen"), None);
    }
}
