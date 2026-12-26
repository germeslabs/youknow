//! Failures in the middle of a change, which need a disk that fails on demand. The rest is in `tests/`.

use std::cell::Cell;
use std::fs;
use std::time::Duration;

use tempfile::TempDir;

use super::*;

/// Runs a step of the real disk, then does what the test asks after the first exchange.
struct Interrupted<'a> {
    after_exchange: &'a dyn Fn(&Path),
    failing_read: bool,
    exchanged: Cell<bool>,
}

impl Disk for Interrupted<'_> {
    fn read(&self, path: &Path) -> Result<Option<Vec<u8>>, Problem> {
        if self.exchanged.get() && self.failing_read {
            return Err(Problem::Io(std::io::ErrorKind::Other));
        }
        RealDisk.read(path)
    }

    fn replace(&self, path: &Path, expected: Option<&[u8]>, new: &[u8]) -> Result<(), Problem> {
        RealDisk.replace(path, expected, new)?;
        if !self.exchanged.replace(true) {
            (self.after_exchange)(path);
        }
        Ok(())
    }

    fn delete(&self, path: &Path) -> Result<(), Problem> {
        RealDisk.delete(path)
    }
}

const CODEX: &str = "# mine\nmodel = \"gpt\"\n";
const CLAUDE: &str = "{\n  \"numStartups\": 3\n}\n";

fn plan(folder: &TempDir, client: Client, before: Option<&str>) -> Plan {
    let settings = folder.path().join("settings");
    if let Some(before) = before {
        fs::write(&settings, before).unwrap();
    }
    let launch = Launch::new(&std::env::current_exe().unwrap(), "main", &[]).unwrap();
    let action = Action::Register {
        launch,
        previous: Vec::new(),
    };
    Plan::new(client, &settings, action).unwrap()
}

#[test]
fn restores_the_settings_when_the_result_cannot_be_checked() {
    for (client, before) in [(Client::Codex, CODEX), (Client::ClaudeCode, CLAUDE)] {
        for before in [Some(before), None] {
            let folder = TempDir::new().unwrap();
            let disk = Interrupted {
                after_exchange: &|_| {},
                failing_read: true,
                exchanged: Cell::new(false),
            };
            let result = plan(&folder, client, before).apply_on(&disk);

            assert!(matches!(result, Err(Problem::Restored)));
            let settings = folder.path().join("settings");
            assert_eq!(fs::read_to_string(settings).ok().as_deref(), before);
            assert_eq!(
                fs::read_dir(folder.path()).unwrap().count(),
                usize::from(before.is_some())
            );
        }
    }
}

#[test]
fn leaves_what_another_program_wrote_right_after() {
    let folder = TempDir::new().unwrap();
    let disk = Interrupted {
        after_exchange: &|path| fs::write(path, "model = \"other\"\n").unwrap(),
        failing_read: false,
        exchanged: Cell::new(false),
    };
    let result = plan(&folder, Client::Codex, Some(CODEX)).apply_on(&disk);

    assert!(matches!(result, Err(Problem::Overwritten)));
    let after = fs::read_to_string(folder.path().join("settings")).unwrap();
    assert_eq!(after, "model = \"other\"\n");
}

#[test]
fn refuses_a_write_between_the_last_read_and_the_exchange() {
    let folder = TempDir::new().unwrap();
    let settings = folder.path().join("settings");
    fs::write(&settings, "user = 1\n").unwrap();

    let result = RealDisk.replace(&settings, Some(b"user = 0\n"), b"ours = 1\n");
    assert!(matches!(result, Err(Problem::ChangedSincePreview)));
    assert_eq!(fs::read_to_string(&settings).unwrap(), "user = 1\n");

    // A file that appeared where there was none.
    let result = RealDisk.replace(&settings, None, b"ours = 1\n");
    assert!(matches!(result, Err(Problem::ChangedSincePreview)));
    assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
}

#[test]
fn takes_the_lock_of_claude_code_only_when_it_is_free_or_left_behind() {
    let folder = TempDir::new().unwrap();
    let settings = folder.path().join("settings");
    let lock = folder.path().join("settings.lock");
    let (short, long) = (Duration::from_millis(200), Duration::from_secs(60));

    fs::create_dir(&lock).unwrap();
    let result = ClaudeLock::take_within(&settings, long, short);
    assert!(matches!(result, Err(Problem::Busy)));
    assert!(lock.exists(), "the lock of somebody else stays");

    // The owner crashed while we wait.
    let ours = ClaudeLock::take_within(&settings, short, long).unwrap();
    assert!(lock.exists());
    drop(ours);
    assert!(!lock.exists());
}
