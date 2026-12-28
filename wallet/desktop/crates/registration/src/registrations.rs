use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use youknow_wallet_ipc::Name;

use crate::client::Installation;
use crate::launch::Launch;
use crate::plan::{Change, Plan, Receipt, plan_registration, plan_removal};
use crate::problem::Problem;

/// What this installation has registered, in a file of its own such as `~/.youknow/registrations.json`. Nothing in it is
/// secret. Without it an entry in the settings of a client could not be told from one that the user made.
#[derive(Clone)]
pub struct Registrations(Arc<Mutex<PathBuf>>);

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Records {
    registrations: Vec<Record>,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Record {
    profile_id: Name,
    receipt: Receipt,
}

impl Registrations {
    pub fn new(file: PathBuf) -> Self {
        Self(Arc::new(Mutex::new(file)))
    }

    /// Prepares the registration in one client, see [`plan_registration`].
    pub fn plan(&self, installation: &Installation, launch: &Launch) -> Result<Plan, Problem> {
        let receipts: Vec<_> = self.locked(|file| {
            let records = Records::read(file)?.registrations;
            Ok(records.into_iter().map(|record| record.receipt).collect())
        })?;
        plan_registration(installation, launch, &receipts)
    }

    /// Writes a plan after the owner agreed to it. The settings can wait for a lock of Claude Code for some seconds, so
    /// do not call it on a thread that draws a window.
    pub fn register(&self, profile_id: &Name, plan: Plan) -> Result<(), Problem> {
        let Some(receipt) = plan.receipt() else {
            return plan.apply().map(|_| ());
        };
        let record = Record {
            profile_id: profile_id.clone(),
            receipt,
        };
        self.locked(|file| {
            // First the record, then the entry: after a crash between them we know of an entry that is not there, which
            // is harmless. The other way round it would stay in the settings for ever.
            let mut records = Records::read(file)?;
            if !records.registrations.contains(&record) {
                records.registrations.push(record.clone());
                records.write(file)?;
            }
            plan.apply()?;
            // The client has one entry of ours, so everything older about it is over.
            records
                .registrations
                .retain(|other| *other == record || !other.is_in_the_same_file(&record));
            records.write(file)
        })
    }

    /// Prepares to take our entry out of one client. Nothing if no entry of ours is there, also when somebody else uses the
    /// name now. An entry that was changed by hand is [`Problem::Altered`].
    pub fn plan_removal(&self, installation: &Installation) -> Result<Option<Plan>, Problem> {
        let records = self.locked(Records::read)?.registrations;
        let mut altered = None;
        for Record { receipt, .. } in records {
            if receipt.client != installation.client || receipt.settings != installation.settings {
                continue;
            }
            match plan_removal(&receipt) {
                Ok(plan) if plan.change() == Change::Remove => return Ok(Some(plan)),
                // There can be more than one receipt, for example after a crash, and the entry matches only one.
                Ok(_) | Err(Problem::NameTaken(_)) => {}
                Err(problem @ Problem::Altered(_)) => altered = Some(problem),
                Err(problem) => return Err(problem),
            }
        }
        altered.map_or(Ok(None), Err)
    }

    /// Removes the entry after the owner agreed to it. Like [`register`](Self::register) it can wait for some seconds.
    pub fn unregister(&self, plan: Plan) -> Result<(), Problem> {
        let (client, settings) = (plan.client(), plan.settings().to_owned());
        self.locked(|file| {
            // First the entry, then the list, as in `register`: a crash between them leaves only a record too many.
            plan.apply()?;
            let mut records = Records::read(file)?;
            records.registrations.retain(|Record { receipt, .. }| {
                receipt.client != client || receipt.settings != settings
            });
            records.write(file)
        })
    }

    /// Takes the entries of a profile out of every client. One that fails does not stop the others, and a repeated call
    /// goes on with what is left.
    pub fn remove_all(&self, profile_id: &Name) -> Result<(), Problem> {
        self.locked(|file| {
            let mut records = Records::read(file)?;
            let mut result = Ok(());
            let mut settings: Vec<Record> = Vec::new();
            for record in records
                .registrations
                .iter()
                .filter(|record| record.profile_id == *profile_id)
            {
                if !settings
                    .iter()
                    .any(|other| other.is_in_the_same_file(record))
                {
                    settings.push(record.clone());
                }
            }
            for one in settings {
                let is_part = |record: &Record| {
                    record.profile_id == *profile_id && record.is_in_the_same_file(&one)
                };
                let receipts = records
                    .registrations
                    .iter()
                    .filter(|record| is_part(record));
                match remove_entry(receipts.map(|record| &record.receipt)) {
                    Ok(()) => {
                        records.registrations.retain(|record| !is_part(record));
                        records.write(file)?;
                    }
                    Err(problem) => result = Err(problem),
                }
            }
            result
        })
    }

    fn locked<T>(&self, work: impl FnOnce(&Path) -> Result<T, Problem>) -> Result<T, Problem> {
        work(&self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

/// Removes the entry in one settings file. It can match any of the receipts, because a crash can leave more than one.
fn remove_entry<'a>(receipts: impl Iterator<Item = &'a Receipt>) -> Result<(), Problem> {
    for receipt in receipts {
        match remove_once_or_again(receipt) {
            // Somebody else's entry now, or one that a later receipt describes.
            Err(Problem::NameTaken(_)) => {}
            result => return result,
        }
    }
    Ok(())
}

/// The clients write their settings at any time, so a change in between is normal. There is no preview that it could
/// make wrong: whatever the new text is, only an entry that is still exactly ours goes.
fn remove_once_or_again(receipt: &Receipt) -> Result<(), Problem> {
    const ATTEMPTS: u32 = 5;

    let mut result = Ok(());
    for _ in 0..ATTEMPTS {
        result = plan_removal(receipt).and_then(Plan::apply).map(|_| ());
        if !matches!(
            result,
            Err(Problem::ChangedSincePreview | Problem::Overwritten)
        ) {
            break;
        }
    }
    result
}

impl Record {
    fn is_in_the_same_file(&self, other: &Self) -> bool {
        self.receipt.client == other.receipt.client
            && self.receipt.settings == other.receipt.settings
    }
}

impl Records {
    fn read(file: &Path) -> Result<Self, Problem> {
        match fs::read(file) {
            // A damaged list is not an empty one: that would forget entries without a word.
            Ok(text) => serde_json::from_slice(&text).map_err(|_| Problem::DamagedRecords),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            Err(error) => Err(error.into()),
        }
    }

    fn write(&self, file: &Path) -> Result<(), Problem> {
        let folder = file.parent().ok_or(Problem::DamagedRecords)?;
        let mut new = tempfile::NamedTempFile::new_in(folder)?;
        serde_json::to_writer_pretty(&mut new, self).map_err(io::Error::from)?;
        new.write_all(b"\n")?;
        new.as_file().sync_all()?;
        new.persist(file).map_err(|failure| failure.error)?;
        Ok(())
    }
}
