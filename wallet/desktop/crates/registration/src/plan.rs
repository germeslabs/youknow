use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::client::{Client, Installation};
use crate::entry::{Entry, Kind, Place};
use crate::file::{ClaudeLock, Disk, RealDisk};
use crate::launch::Launch;
use crate::problem::Problem;
use crate::{claude, codex};

/// What a registration wrote and where. Keep it: an entry counts as ours only if it starts exactly this launch.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Receipt {
    pub client: Client,
    pub settings: PathBuf,
    pub launch: Launch,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Change {
    Add,
    /// The executable moved, the profile changed or an earlier registration needs a new default.
    Update,
    Remove,
    /// The settings are already as they should be.
    Nothing,
}

/// What the local server may offer after the registration.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Access {
    /// The user settings show no direct access to a Coinbase wallet. This does not prove isolation: settings inside
    /// a project, plugins and the shell of the agent are not checked here.
    NoDirectAccessFound,
    /// These servers give the agent a Coinbase wallet past the checks of YouKnow. Whether it is the wallet of the same
    /// buyer cannot be seen from the settings, so keep purchases off until isolation is established. The entries stay.
    PublicReadsOnly(Vec<Place>),
}

/// One exact change of the settings of one client. It has no `Debug`, because it holds the text of the file.
pub struct Plan {
    client: Client,
    settings: PathBuf,
    action: Action,
    change: Change,
    direct_cdp: Vec<Place>,
}

#[derive(Clone)]
enum Action {
    Register {
        launch: Launch,
        previous: Vec<Launch>,
    },
    Remove {
        launch: Launch,
    },
}

/// Prepares the registration in one client. `previous` has the receipts of earlier registrations: an entry
/// that starts one of them is ours and is updated. [`Registrations`](crate::Registrations) keeps them.
pub fn plan_registration(
    installation: &Installation,
    launch: &Launch,
    previous: &[Receipt],
) -> Result<Plan, Problem> {
    installation.check_version()?;
    let previous = previous
        .iter()
        .filter(|receipt| {
            receipt.client == installation.client && receipt.settings == installation.settings
        })
        .map(|receipt| receipt.launch.clone())
        .collect();
    Plan::new(
        installation.client,
        &installation.settings,
        Action::Register {
            launch: launch.clone(),
            previous,
        },
    )
}

/// Prepares the removal of the entry that the receipt describes. It works without the client and without the
/// executable. An entry that changed since stays, and nothing but the settings of the client is touched.
pub fn plan_removal(receipt: &Receipt) -> Result<Plan, Problem> {
    Plan::new(
        receipt.client,
        &receipt.settings,
        Action::Remove {
            launch: receipt.launch.clone(),
        },
    )
}

impl Plan {
    fn new(client: Client, settings: &Path, action: Action) -> Result<Self, Problem> {
        let content = Content::read(client, settings, &RealDisk)?;
        let (change, direct_cdp) = decide(client, &content.text, &action)?;
        Ok(Self {
            client,
            settings: settings.to_owned(),
            action,
            change,
            direct_cdp,
        })
    }

    pub fn client(&self) -> Client {
        self.client
    }

    pub fn settings(&self) -> &Path {
        &self.settings
    }

    pub fn change(&self) -> Change {
        self.change
    }

    pub fn access(&self) -> Access {
        if self.direct_cdp.is_empty() {
            Access::NoDirectAccessFound
        } else {
            Access::PublicReadsOnly(self.direct_cdp.clone())
        }
    }

    /// The entry that the change writes or removes, in the format of the client. The rest of the file is not shown,
    /// because it can contain keys. An update keeps other harmless settings of the entry, such as time limits.
    pub fn preview(&self) -> String {
        let (Action::Register { launch, .. } | Action::Remove { launch }) = &self.action;
        match self.client {
            Client::Codex => codex::new_entry(launch),
            Client::ClaudeCode => {
                format!("\"{}\": {}", crate::SERVER_NAME, claude::new_entry(launch))
            }
        }
    }

    /// What [`apply`](Self::apply) will return for a registration.
    pub(crate) fn receipt(&self) -> Option<Receipt> {
        match &self.action {
            Action::Register { launch, .. } => Some(Receipt {
                client: self.client,
                settings: self.settings.clone(),
                launch: launch.clone(),
            }),
            Action::Remove { .. } => None,
        }
    }

    /// Writes the change. Call it only after the owner agreed to this plan. The settings are read again: if the client
    /// changed something else meanwhile, that is kept, and if the change itself would now be another one, it is refused.
    /// Returns the receipt of a registration, and nothing for a removal.
    pub fn apply(self) -> Result<Option<Receipt>, Problem> {
        self.apply_on(&RealDisk)
    }

    fn apply_on(self, disk: &dyn Disk) -> Result<Option<Receipt>, Problem> {
        // Codex has no lock of its own, so at least two windows of ours never write together.
        static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
        let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
        let _lock = match self.client {
            Client::ClaudeCode if self.change != Change::Nothing => {
                Some(ClaudeLock::take(&self.settings)?)
            }
            _ => None,
        };

        let before = Content::read(self.client, &self.settings, disk)?;
        // A new conflict is reported as a change too: the owner has not seen it.
        match decide(self.client, &before.text, &self.action) {
            Ok((change, direct_cdp)) if change == self.change && direct_cdp == self.direct_cdp => {}
            Err(Problem::MalformedSettings) => return Err(Problem::MalformedSettings),
            _ => return Err(Problem::ChangedSincePreview),
        }
        if self.change != Change::Nothing {
            self.write(disk, &before)?;
        }
        Ok(self.receipt())
    }

    fn write(&self, disk: &dyn Disk, before: &Content) -> Result<(), Problem> {
        let text =
            edit(self.client, &before.text, &self.action).ok_or(Problem::MalformedSettings)?;
        // The edit is checked before anything is written: our entry is right and everything else is the same.
        if !self.is_done(&text) || rest(self.client, &text) != rest(self.client, &before.text) {
            return Err(Problem::MalformedSettings);
        }
        let new = before.encode(&text);
        disk.replace(&self.settings, before.bytes.as_deref(), &new)?;

        let after = disk.read(&self.settings);
        match after {
            // The client may already have added something of its own, that is fine as long as our entry is right.
            Ok(Some(after))
                if Content::decode(after.clone())
                    .is_some_and(|after| self.is_done(&after.text)) =>
            {
                Ok(())
            }
            Ok(after) if after.as_deref() != Some(&new) => Err(Problem::Overwritten),
            _ => {
                let restored = match &before.bytes {
                    Some(old) => disk.replace(&self.settings, Some(&new), old),
                    None => disk.delete(&self.settings),
                };
                match restored {
                    Ok(()) => Err(Problem::Restored),
                    Err(Problem::ChangedSincePreview) => Err(Problem::Overwritten),
                    Err(problem) => Err(problem),
                }
            }
        }
    }

    fn is_done(&self, text: &str) -> bool {
        matches!(
            decide(self.client, text, &self.action),
            Ok((Change::Nothing, _))
        )
    }
}

/// The text of a settings file and what is needed to write it back in the same form.
struct Content {
    bytes: Option<Vec<u8>>,
    text: String,
    marked: bool,
}

const MARK: char = '\u{feff}';

impl Content {
    fn read(client: Client, settings: &Path, disk: &dyn Disk) -> Result<Self, Problem> {
        match disk.read(settings)? {
            Some(bytes) => Self::decode(bytes).ok_or(Problem::MalformedSettings),
            None => Ok(Self {
                bytes: None,
                text: match client {
                    Client::Codex => String::new(),
                    Client::ClaudeCode => "{}\n".to_owned(),
                },
                marked: false,
            }),
        }
    }

    /// Editors on Windows can put a byte order mark at the start. Both clients accept it.
    fn decode(bytes: Vec<u8>) -> Option<Self> {
        let text = String::from_utf8(bytes.clone()).ok()?;
        let unmarked = text.strip_prefix(MARK);
        Some(Self {
            bytes: Some(bytes),
            marked: unmarked.is_some(),
            text: unmarked.unwrap_or(&text).to_owned(),
        })
    }

    fn encode(&self, text: &str) -> Vec<u8> {
        let mut text = with_line_ends_of(&self.text, text);
        if self.marked {
            text.insert(0, MARK);
        }
        text.into_bytes()
    }
}

/// The library for TOML writes one kind of line end. Lines before and after the change get their own back, and new ones are
/// like the first line of the file.
fn with_line_ends_of(old: &str, new: &str) -> String {
    fn split(text: &str) -> Vec<(&str, &str)> {
        let lines = text.split_inclusive('\n');
        let split = lines.map(|line| {
            let content = line.trim_end_matches('\n');
            let content = content.strip_suffix('\r').unwrap_or(content);
            line.split_at(content.len())
        });
        split.collect()
    }
    let (old, new) = (split(old), split(new));
    let shorter = old.len().min(new.len());
    let same = |(a, b): &(&(&str, &str), &(&str, &str))| a.0 == b.0;
    let before = old.iter().zip(&new).take_while(same).count();
    let after = old.iter().rev().zip(new.iter().rev());
    let after = after.take(shorter - before).take_while(same).count();
    let usual = old.first().map_or("\n", |line| line.1);

    let mut text = String::new();
    for (index, (content, end)) in new.iter().enumerate() {
        let from_end = new.len() - index;
        let old_end = if index < before {
            old[index].1
        } else if from_end <= after {
            old[old.len() - from_end].1
        } else {
            usual
        };
        text.push_str(content);
        // The last line can have no end at all, before or after the change.
        text.push_str(match (*end, old_end) {
            ("", _) => "",
            (_, "\r\n") => "\r\n",
            _ => "\n",
        });
    }
    text
}

fn entries(client: Client, text: &str) -> Option<Vec<Entry>> {
    match client {
        Client::Codex => codex::entries(text),
        Client::ClaudeCode => claude::entries(text),
    }
}

fn rest(client: Client, text: &str) -> Option<Value> {
    match client {
        Client::Codex => codex::rest(text),
        Client::ClaudeCode => claude::rest(text),
    }
}

fn edit(client: Client, text: &str, action: &Action) -> Option<String> {
    match (client, action) {
        (Client::Codex, Action::Register { launch, .. }) => codex::with_entry(text, launch),
        (Client::Codex, Action::Remove { .. }) => codex::without_entry(text),
        (Client::ClaudeCode, Action::Register { launch, .. }) => claude::with_entry(text, launch),
        (Client::ClaudeCode, Action::Remove { .. }) => claude::without_entry(text),
    }
}

/// What the action means for these settings, and the servers with direct access to a wallet.
fn decide(client: Client, text: &str, action: &Action) -> Result<(Change, Vec<Place>), Problem> {
    let entries = entries(client, text).ok_or(Problem::MalformedSettings)?;
    let ours = entries.iter().find(|entry| entry.is_ours_by_name());
    match action {
        Action::Remove { launch } => match ours {
            None => Ok((Change::Nothing, Vec::new())),
            Some(entry) if entry.starts(launch) => Ok((Change::Remove, Vec::new())),
            Some(entry) if entry.reaches(launch) => Err(Problem::Altered(entry.place.clone())),
            Some(entry) => Err(Problem::NameTaken(entry.place.clone())),
        },
        Action::Register { launch, previous } => {
            let change = match ours {
                None => Change::Add,
                Some(entry) if entry.starts(launch) && !entry.needs_update => Change::Nothing,
                Some(entry) if previous.iter().any(|previous| entry.starts(previous)) => {
                    Change::Update
                }
                // Do not rewrite an identical launch without a receipt to add a new default.
                Some(entry) if entry.starts(launch) => Change::Nothing,
                Some(entry) => return Err(Problem::NameTaken(entry.place.clone())),
            };
            let mut connected = Vec::new();
            let mut direct_cdp = Vec::new();
            for entry in entries.iter().filter(|entry| !entry.is_ours_by_name()) {
                match entry.kind(launch) {
                    Kind::Launches | Kind::OtherYouKnow => connected.push(entry.place.clone()),
                    Kind::DirectCdp => direct_cdp.push(entry.place.clone()),
                    Kind::Unrelated => {}
                }
            }
            if connected.is_empty() {
                Ok((change, direct_cdp))
            } else {
                Err(Problem::AlreadyConnected(connected))
            }
        }
    }
}

#[cfg(test)]
#[path = "plan_tests.rs"]
mod tests;
