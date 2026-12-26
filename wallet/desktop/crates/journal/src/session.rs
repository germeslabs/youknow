//! Tells whether the process that made an operation still runs.
//!
//! Each open journal holds a lock on its own file. The system drops the lock when the process ends, also after a crash.
//! A time limit would be worse: a computer that slept would look like a crash.

use std::fs::{self, File, TryLockError};
use std::path::{Path, PathBuf};

use crate::error::Result;
use crate::types::random_hex;

pub struct Session {
    id: String,
    directory: PathBuf,
    // Held for the life of the session.
    _lock: File,
}

impl Session {
    pub fn start(journal: &Path) -> Result<Self> {
        let mut directory = journal.as_os_str().to_owned();
        directory.push(".sessions");
        let directory = PathBuf::from(directory);
        fs::create_dir_all(&directory)?;
        let id = random_hex()?;
        let lock = File::create_new(directory.join(&id))?;
        lock.lock()?;
        Ok(Self {
            id,
            directory,
            _lock: lock,
        })
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn has_ended(&self, other: &str) -> Result<bool> {
        if other == self.id {
            return Ok(false);
        }
        let file = match File::options()
            .read(true)
            .write(true)
            .open(self.directory.join(other))
        {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(true),
            Err(error) => return Err(error.into()),
        };
        match file.try_lock() {
            Ok(()) => Ok(true),
            Err(TryLockError::WouldBlock) => Ok(false),
            Err(TryLockError::Error(error)) => Err(error.into()),
        }
    }

    /// Removes the file of an ended session. Ids are never used again, so a file that stays does no harm.
    pub fn forget(&self, ended: &str) {
        let _ = fs::remove_file(self.directory.join(ended));
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.forget(&self.id);
    }
}
