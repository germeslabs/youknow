use std::io::Read;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use tempfile::TempDir;

/// Stops the program at the end of the test.
pub struct Running(pub Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// A message bus of its own: a test never touches the keyring or the session of the person who runs it.
pub struct Bus {
    pub address: String,
    _daemon: Running,
    _folder: TempDir,
}

impl Bus {
    pub fn start() -> Self {
        let folder = TempDir::new().unwrap();
        let config = folder.path().join("bus.conf");
        let address = format!("unix:path={}", folder.path().join("bus").display());
        let text = format!(
            r#"<busconfig><listen>{address}</listen><auth>EXTERNAL</auth><policy context="default">
            <allow own="*"/><allow send_destination="*"/><allow receive_sender="*"/></policy></busconfig>"#
        );
        std::fs::write(&config, text).unwrap();
        let mut daemon = Command::new("dbus-daemon")
            .arg(format!("--config-file={}", config.display()))
            .args(["--nofork", "--print-address"])
            .stdout(Stdio::piped())
            .spawn()
            .expect("these tests need dbus-daemon");
        // It prints the address when it is ready.
        let ready = daemon.stdout.as_mut().unwrap().read(&mut [0; 256]);
        assert_ne!(ready.unwrap(), 0, "the bus did not start");
        Self {
            address,
            _daemon: Running(daemon),
            _folder: folder,
        }
    }
}

#[allow(dead_code)] // Not every test file waits.
pub fn wait_until(what: &str, mut is_done: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(10);
    while !is_done() {
        assert!(Instant::now() < end, "waited too long: {what}");
        thread::sleep(Duration::from_millis(20));
    }
}
