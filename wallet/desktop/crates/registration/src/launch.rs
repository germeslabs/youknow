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
    pub fn new(executable: &Path, profile: &str) -> Result<Self, Problem> {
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
        // Claude Code replaces `${NAME}` in a command, and there is no way to escape it.
        if text.contains("${") {
            return Err(Problem::InvalidLaunch("its path contains `${`"));
        }
        if !is_executable(executable) {
            return Err(Problem::InvalidLaunch(
                "there is no executable file at its path",
            ));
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
