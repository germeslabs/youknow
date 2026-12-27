use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::CliError;

/// The CLI is told to keep its settings here. The folder must not exist: then there is no profile, URL or history.
pub(crate) const NO_CONFIG: &str = "no-config";

/// One exact build of the CLI, shipped with the desktop app and never downloaded at run time. `files` are all the files
/// that `cdp mcp` loads. Skills and the install script of the package are not used.
#[derive(Debug, Clone, Deserialize)]
pub struct Release {
    pub version: String,
    /// SHA-256 in hexadecimal by path.
    pub files: BTreeMap<String, String>,
}

impl Release {
    pub fn pinned() -> Self {
        serde_json::from_str(include_str!("../release.json")).expect("release.json is valid")
    }

    /// Before every start. It does not protect from a program that can write into the installed app: the installer has to
    /// keep this folder out of its reach.
    pub(crate) fn verify(&self, package: &Path) -> Result<PathBuf, CliError> {
        let mismatch = |_| CliError::ArtifactMismatch;
        if !package.is_absolute() || self.files.is_empty() {
            return Err(CliError::ArtifactMismatch);
        }
        let folder = plain(fs::canonicalize(package).map_err(mismatch)?);
        for (name, expected) in &self.files {
            let path = folder.join(name);
            if !fs::symlink_metadata(&path).map_err(mismatch)?.is_file() {
                return Err(CliError::ArtifactMismatch);
            }
            let hash = Sha256::digest(fs::read(&path).map_err(mismatch)?);
            let actual: String = hash.iter().map(|byte| format!("{byte:02x}")).collect();
            if actual != *expected {
                return Err(CliError::ArtifactMismatch);
            }
        }
        match fs::symlink_metadata(folder.join(NO_CONFIG)) {
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(folder),
            _ => Err(CliError::ArtifactMismatch),
        }
    }
}

/// Windows returns `\\?\C:\...`, which Node does not match with its own paths.
fn plain(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|text| text.strip_prefix(r"\\?\")) {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => path,
    }
}
