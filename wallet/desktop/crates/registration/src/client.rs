use std::env;
use std::fmt;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::problem::Problem;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Client {
    Codex,
    ClaudeCode,
}

impl Client {
    pub const ALL: [Self; 2] = [Self::Codex, Self::ClaudeCode];

    /// The oldest version whose settings were checked with the real client, see the README.
    pub fn minimum_version(self) -> Version {
        match self {
            Self::Codex => Version(0, 100, 0),
            Self::ClaudeCode => Version(2, 0, 0),
        }
    }

    fn program(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::ClaudeCode => "claude",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Version(pub u32, pub u32, pub u32);

impl Version {
    /// Reads `codex-cli 0.180.0` and `2.1.358 (Claude Code)`.
    fn parse(output: &str) -> Option<Self> {
        output.split_whitespace().find_map(|word| {
            // A preview such as `0.181.0-alpha.2` counts as its release.
            let mut parts = word.split(['-', '+']).next()?.split('.').map(str::parse);
            match (parts.next(), parts.next(), parts.next(), parts.next()) {
                (Some(Ok(major)), Some(Ok(minor)), Some(Ok(patch)), None) => {
                    Some(Self(major, minor, patch))
                }
                _ => None,
            }
        })
    }
}

impl fmt::Display for Version {
    fn fmt(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        write!(formatter, "{}.{}.{}", self.0, self.1, self.2)
    }
}

/// Where clients and their settings are looked for. Tests pass folders of their own.
#[derive(Clone, Debug)]
pub struct Locations {
    pub home: PathBuf,
    /// `CODEX_HOME`, if the user moved the settings of Codex.
    pub codex_home: Option<PathBuf>,
    /// `CLAUDE_CONFIG_DIR`, if the user moved the settings of Claude Code.
    pub claude_config_dir: Option<PathBuf>,
    /// Folders with programs.
    pub programs: Vec<PathBuf>,
}

impl Locations {
    /// The locations of the current user. An app started from the desktop does not see variables that are set only in
    /// a shell profile, so a person who moved the settings that way needs to name the folder.
    pub fn of_user() -> Option<Self> {
        let home = env::home_dir().filter(|home| home.is_absolute())?;
        let folder = |name| {
            env::var_os(name)
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
        };
        let mut programs: Vec<PathBuf> = env::var_os("PATH")
            .map(|path| env::split_paths(&path).collect())
            .unwrap_or_default();
        // A desktop app often gets a shorter `PATH` than a terminal.
        programs.extend([".local/bin", ".npm-global/bin"].map(|folder| home.join(folder)));
        if cfg!(windows) {
            programs.extend(folder("APPDATA").map(|folder| folder.join("npm")));
        } else {
            programs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
        }
        programs.retain(|folder| folder.is_absolute());
        Some(Self {
            codex_home: folder("CODEX_HOME"),
            claude_config_dir: folder("CLAUDE_CONFIG_DIR"),
            home,
            programs,
        })
    }

    fn settings(&self, client: Client) -> PathBuf {
        match client {
            Client::Codex => self
                .codex_home
                .clone()
                .unwrap_or_else(|| self.home.join(".codex"))
                .join("config.toml"),
            Client::ClaudeCode => {
                let folder = self.claude_config_dir.clone();
                // Claude Code still prefers the file of its first versions when it is there.
                let old = folder
                    .clone()
                    .unwrap_or_else(|| self.home.join(".claude"))
                    .join(".config.json");
                if old.is_file() {
                    old
                } else {
                    folder
                        .unwrap_or_else(|| self.home.clone())
                        .join(".claude.json")
                }
            }
        }
    }

    fn program(&self, client: Client) -> Option<PathBuf> {
        let extensions: &[&str] = if cfg!(windows) {
            &[".exe", ".cmd"]
        } else {
            &[""]
        };
        self.programs.iter().find_map(|folder| {
            extensions
                .iter()
                .map(|extension| folder.join(format!("{}{extension}", client.program())))
                .find(|program| program.is_file())
        })
    }
}

/// A client on this computer. A path in it can contain the name of the user, so it is not for the agent.
#[derive(Clone, Debug)]
pub struct Installation {
    pub client: Client,
    pub settings: PathBuf,
    /// Nothing if the client was found only by its settings, for example as an extension of an editor, or if it did not
    /// tell its version.
    pub version: Option<Version>,
}

impl Installation {
    pub(crate) fn check_version(&self) -> Result<(), Problem> {
        let minimum = self.client.minimum_version();
        match self.version {
            Some(found) if found < minimum => Err(Problem::UnsupportedVersion { found, minimum }),
            _ => Ok(()),
        }
    }
}

/// Looks for a client. Nothing means that it is absent: no program and no settings.
pub fn find(client: Client, locations: &Locations) -> Option<Installation> {
    let settings = locations.settings(client);
    let program = locations.program(client);
    // Codex works for a long time without `config.toml`, and an app started from the desktop does not see the programs of a
    // version manager such as nvm. The folder is then the only trace. That of Claude Code would say nothing: it is the home.
    let is_used = fs::symlink_metadata(&settings).is_ok()
        || (client == Client::Codex && settings.parent().is_some_and(Path::is_dir));
    if program.is_none() && !is_used {
        return None;
    }
    Some(Installation {
        client,
        settings,
        version: program.and_then(|program| read_version(&program, locations)),
    })
}

fn read_version(program: &Path, locations: &Locations) -> Option<Version> {
    const LIMIT: Duration = Duration::from_secs(5);

    let mut command = Command::new(program);
    // The client gets no variables of the wallet service, only what a program needs to start.
    command.env_clear();
    for name in [
        "SystemRoot",
        "PATHEXT",
        "ComSpec",
        "TEMP",
        "TMP",
        "APPDATA",
        "LOCALAPPDATA",
    ] {
        if let Some(value) = env::var_os(name) {
            command.env(name, value);
        }
    }
    // The app has no console, so Windows would open one for each client.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .arg("--version")
        .env("PATH", env::join_paths(&locations.programs).ok()?)
        .env("HOME", &locations.home)
        .env("USERPROFILE", &locations.home)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    // A version fits into the buffer of the pipe, so the client never waits for a reader.
    let start = Instant::now();
    let finished = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if start.elapsed() < LIMIT => thread::sleep(Duration::from_millis(20)),
            _ => break false,
        }
    };
    if !finished {
        let _ = child.kill();
        let _ = child.wait();
        return None;
    }
    // A process that the client left behind can hold the pipe open. So this does not read to the end, and if there is nothing
    // to read, only the thread waits for that process.
    let mut stdout = child.stdout.take()?;
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut buffer = [0; 256];
        let read = stdout.read(&mut buffer).unwrap_or(0);
        let _ = sender.send(String::from_utf8_lossy(&buffer[..read]).into_owned());
    });
    let output = receiver
        .recv_timeout(LIMIT.saturating_sub(start.elapsed()))
        .ok()?;
    Version::parse(&output)
}

#[cfg(test)]
mod tests {
    use super::Version;

    #[test]
    fn reads_the_version_of_both_clients() {
        assert_eq!(
            Version::parse("codex-cli 0.180.0\n"),
            Some(Version(0, 180, 0))
        );
        assert_eq!(
            Version::parse("2.1.358 (Claude Code)\n"),
            Some(Version(2, 1, 358))
        );
        assert_eq!(
            Version::parse("codex-cli 0.181.0-alpha.2"),
            Some(Version(0, 181, 0))
        );
        assert_eq!(Version::parse("command not found"), None);
        assert!(Version(0, 100, 0) > Version(0, 99, 9));
    }
}
