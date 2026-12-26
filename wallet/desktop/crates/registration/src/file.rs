use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use crate::problem::Problem;

/// The settings file of a client. Tests replace it to fail at a chosen step.
pub trait Disk {
    /// Nothing if there is no file yet.
    fn read(&self, path: &Path) -> Result<Option<Vec<u8>>, Problem>;
    /// Replaces the whole file at once, or creates it. Refuses if it is no longer what `expected` says.
    fn replace(&self, path: &Path, expected: Option<&[u8]>, new: &[u8]) -> Result<(), Problem>;
    fn delete(&self, path: &Path) -> Result<(), Problem>;
}

pub struct RealDisk;

impl Disk for RealDisk {
    fn read(&self, path: &Path) -> Result<Option<Vec<u8>>, Problem> {
        match resolve(path)? {
            Some(file) => Ok(Some(fs::read(file)?)),
            None => Ok(None),
        }
    }

    fn replace(&self, path: &Path, expected: Option<&[u8]>, new: &[u8]) -> Result<(), Problem> {
        // People link these files from a folder with their settings. The link stays, its target changes.
        let existing = resolve(path)?;
        let target = existing.as_deref().unwrap_or(path);
        let folder = target
            .parent()
            .ok_or(Problem::Io(io::ErrorKind::InvalidInput))?;
        if existing.is_none() && !folder.exists() {
            create_private_folder(folder)?;
        }

        let mut new_file = tempfile::Builder::new()
            .prefix(".youknow-")
            .tempfile_in(folder)?;
        new_file.write_all(new)?;
        if existing.is_some() {
            keep_access(target, new_file.path())?;
        }
        new_file.as_file().sync_all()?;

        // The client can write at any moment, so this comparison is the last step before the exchange.
        if self.read(path)?.as_deref() != expected {
            return Err(Problem::ChangedSincePreview);
        }
        let exchanged = if existing.is_some() {
            new_file.persist(target)
        } else {
            new_file.persist_noclobber(target)
        };
        exchanged.map_err(|failure| match failure.error.kind() {
            io::ErrorKind::AlreadyExists => Problem::ChangedSincePreview,
            _ => failure.error.into(),
        })?;
        Ok(())
    }

    fn delete(&self, path: &Path) -> Result<(), Problem> {
        Ok(fs::remove_file(path)?)
    }
}

/// The file behind a link. A link to nowhere is an error, because writing would replace the link itself.
fn resolve(path: &Path) -> Result<Option<PathBuf>, Problem> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(Some(fs::canonicalize(path)?)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

/// An exchange needs only access to the folder. Refuse it for a file that the user may not write, and keep its mode and
/// group: with the same mode and another group, other people could read it.
fn keep_access(target: &Path, new_file: &Path) -> Result<(), Problem> {
    let old = fs::metadata(target)?;
    if old.permissions().readonly() {
        return Err(Problem::PermissionDenied);
    }
    OpenOptions::new().write(true).open(target)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let new = fs::metadata(new_file)?;
        if old.uid() != new.uid() {
            return Err(Problem::PermissionDenied);
        }
        if old.gid() != new.gid() {
            std::os::unix::fs::chown(new_file, None, Some(old.gid()))?;
        }
        fs::set_permissions(new_file, old.permissions())?;
    }
    #[cfg(not(unix))]
    let _ = new_file;
    Ok(())
}

#[cfg(unix)]
fn create_private_folder(folder: &Path) -> io::Result<()> {
    use std::os::unix::fs::DirBuilderExt;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(folder)
}

#[cfg(not(unix))]
fn create_private_folder(folder: &Path) -> io::Result<()> {
    fs::create_dir_all(folder)
}

/// The lock of Claude Code itself: a folder next to its settings. Every process of it takes the lock for each write and
/// treats one older than ten seconds as left behind by a crash. Checked with 2.1.358.
pub struct ClaudeLock(PathBuf);

impl ClaudeLock {
    /// Waits a little longer than a lock lives after a crash, as Claude Code itself does.
    pub fn take(settings: &Path) -> Result<Self, Problem> {
        Self::take_within(settings, Duration::from_secs(10), Duration::from_secs(12))
    }

    pub fn take_within(
        settings: &Path,
        stale: Duration,
        patience: Duration,
    ) -> Result<Self, Problem> {
        let mut name = settings.as_os_str().to_owned();
        name.push(".lock");
        let folder = PathBuf::from(name);
        let start = Instant::now();
        while start.elapsed() < patience {
            match fs::create_dir(&folder) {
                Ok(()) => return Ok(Self(folder)),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                // `CLAUDE_CONFIG_DIR` can name a folder that Claude Code has not made yet.
                Err(error) if error.kind() == io::ErrorKind::NotFound => {
                    let parent = settings.parent().filter(|parent| !parent.exists());
                    create_private_folder(parent.ok_or(error)?)?;
                    continue;
                }
                Err(error) => return Err(error.into()),
            }
            let age = fs::metadata(&folder)
                .and_then(|lock| lock.modified())
                .ok()
                .and_then(|time| SystemTime::now().duration_since(time).ok());
            if age.is_some_and(|age| age > stale) {
                // Removes only an empty folder, which is all that a lock is. Its owner may be faster.
                match fs::remove_dir(&folder) {
                    Err(error) if error.kind() != io::ErrorKind::NotFound => {
                        return Err(error.into());
                    }
                    _ => {}
                }
            } else {
                thread::sleep(Duration::from_millis(50));
            }
        }
        Err(Problem::Busy)
    }
}

impl Drop for ClaudeLock {
    fn drop(&mut self) {
        let _ = fs::remove_dir(&self.0);
    }
}
