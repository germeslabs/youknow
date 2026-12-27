use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::problem::Problem;

/// The name of the server in both clients.
pub const SERVER_NAME: &str = "youknow";

/// How a client starts the local server: the installed executable and the ID of the wallet profile, nothing else.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Launch {
    executable: String,
    profile: String,
}

impl Launch {
    /// `executable` is the server for agents. `private` lists the programs that only the desktop app may start: the
    /// wallet service, the pinned Coinbase client and the app itself. None of them can be registered, under any path.
    pub fn new(executable: &Path, profile: &str, private: &[&Path]) -> Result<Self, Problem> {
        let text = executable
            .to_str()
            .ok_or(Problem::InvalidLaunch("its path is not valid Unicode"))?;
        if !executable.is_absolute() {
            return Err(Problem::InvalidLaunch("its path is not absolute"));
        }
        if text.chars().any(char::is_control) {
            return Err(Problem::InvalidLaunch(
                "its path contains control characters",
            ));
        }
        if cfg!(target_os = "macos") && is_passing_place(text) {
            return Err(Problem::InvalidLaunch(
                "move YouKnow Wallet to the Applications folder and start it from there",
            ));
        }
        // Claude Code replaces `${NAME}` in a command, and there is no way to escape it.
        if text.contains("${") {
            return Err(Problem::InvalidLaunch("its path contains `${`"));
        }
        if !is_executable(executable) {
            return Err(Problem::InvalidLaunch(
                "there is no executable file at its path",
            ));
        }
        // Compared without links, so another name of a private program does not help.
        let resolved = executable.canonicalize()?;
        for program in private {
            // A list that does not fit the installation protects nothing.
            let program = program.canonicalize().map_err(|_| {
                Problem::InvalidLaunch("a private program of the app is not where it should be")
            })?;
            if program == resolved {
                return Err(Problem::InvalidLaunch(
                    "it is a private program of the app, not the server for agents",
                ));
            }
        }
        // The app gives this value as a whole, `src/config/` of the package reads it. Here it only has to be plain text
        // that no client and no shell reads in another way.
        let valid = (1..=128).contains(&profile.len())
            && !profile.starts_with('-')
            && profile
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-');
        if !valid {
            return Err(Problem::InvalidLaunch("the profile ID is not valid"));
        }
        Ok(Self {
            executable: text.to_owned(),
            profile: profile.to_owned(),
        })
    }

    pub fn command(&self) -> &str {
        &self.executable
    }

    pub fn args(&self) -> [&str; 2] {
        ["--profile", &self.profile]
    }
}

/// Where macOS runs an app that nobody moved out of its disk image or out of Downloads. An entry with such a path would stop
/// working after the image is ejected or the app is started again. Apple offers no way to ask, so this knows the two forms.
fn is_passing_place(path: &str) -> bool {
    path.starts_with("/Volumes/") || path.contains("/AppTranslocation/")
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.metadata()
        .is_ok_and(|file| file.is_file() && file.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

#[cfg(test)]
mod tests {
    use super::is_passing_place;

    #[test]
    fn knows_a_disk_image_and_a_moved_app() {
        let app = "YouKnow Wallet.app/Contents/MacOS/youknow-wallet-agent";
        for place in [
            "/Volumes/YouKnow Wallet/",
            "/private/var/folders/x/y/T/AppTranslocation/0A/d/",
        ] {
            assert!(is_passing_place(&format!("{place}{app}")));
        }
        for place in ["/Applications/", "/Users/one/Applications/"] {
            assert!(!is_passing_place(&format!("{place}{app}")));
        }
    }
}
