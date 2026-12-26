use serde::{Deserialize, Serialize};
use std::{
    io::{self, Write},
    path::Path,
};
use youknow_wallet_ipc::Name;

/// What has to survive a restart so that an agent finds its profile. Nothing in it is secret, and none of it gives a
/// right: the service verifies the process as well.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    version: Version,
    pub installation_id: Name,
    pub profile_id: Name,
    pub generation: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u8", into = "u8")]
struct Version;
impl TryFrom<u8> for Version {
    type Error = &'static str;
    fn try_from(version: u8) -> Result<Self, Self::Error> {
        (version == 1)
            .then_some(Self)
            .ok_or("the file is of another version")
    }
}
impl From<Version> for u8 {
    fn from(_: Version) -> Self {
        1
    }
}

impl Settings {
    /// Reads `~/.youknow/wallet.json` or makes a new one. A damaged file is an error: a new installation id would silently
    /// cut off the agents that are registered with the old one.
    pub fn load(home: &Path) -> io::Result<Self> {
        let folder = home.join(".youknow");
        let path = folder.join("wallet.json");
        match std::fs::read(&path) {
            Ok(text) => serde_json::from_slice(&text).map_err(|error| {
                io::Error::other(format!("{} is damaged: {error}", path.display()))
            }),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                let settings = Self {
                    version: Version,
                    installation_id: Name::random(),
                    profile_id: Name::try_from("buyer".to_owned()).map_err(io::Error::other)?,
                    generation: 0,
                };
                private_folder(&folder)?;
                settings.save(&folder, &path)?;
                Ok(settings)
            }
            Err(error) => Err(error),
        }
    }

    /// Whole or not at all. The temporary file is readable only by its owner.
    fn save(&self, folder: &Path, path: &Path) -> io::Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(folder)?;
        serde_json::to_writer_pretty(&mut file, self)?;
        file.write_all(b"\n")?;
        file.as_file().sync_all()?;
        file.persist(path)?;
        Ok(())
    }

    /// The only launch argument of the local server besides its path: `--profile <this>`. `wallet/src/config/` reads it.
    pub fn launch_profile(&self) -> String {
        format!(
            "{}-{}",
            self.installation_id.as_str(),
            self.profile_id.as_str()
        )
    }
}

fn private_folder(folder: &Path) -> io::Result<()> {
    #[cfg_attr(windows, expect(unused_mut))]
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    match builder.create(folder) {
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        result => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_installation_over_a_restart() {
        let home = tempfile::tempdir().unwrap();
        let first = Settings::load(home.path()).unwrap();
        assert_eq!(first, Settings::load(home.path()).unwrap());
        let other = tempfile::tempdir().unwrap();
        assert_ne!(first, Settings::load(other.path()).unwrap());
        assert_eq!(first.launch_profile().len(), 32 + "-buyer".len());
    }

    #[test]
    fn does_not_replace_a_file_that_it_cannot_read() {
        let home = tempfile::tempdir().unwrap();
        std::fs::create_dir(home.path().join(".youknow")).unwrap();
        let path = home.path().join(".youknow/wallet.json");
        for text in [
            "{",
            r#"{"version":2,"installationId":"a","profileId":"buyer","generation":0}"#,
            r#"{"version":1,"installationId":"../a","profileId":"buyer","generation":0}"#,
            r#"{"version":1,"installationId":"a","profileId":"buyer","generation":0,"apiKey":"x"}"#,
        ] {
            std::fs::write(&path, text).unwrap();
            assert!(Settings::load(home.path()).is_err(), "{text}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
    }
}
