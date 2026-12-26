use crate::channel::Service;
use std::{
    path::PathBuf,
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{
    process::{Child, Command},
    task::spawn_blocking,
    time::{sleep, timeout},
};

/// What a new process of the service consists of. Every path comes from the installed app, never from a message.
#[derive(Debug, Clone)]
pub struct Launch {
    pub node: PathBuf,
    pub script: PathBuf,
    /// The home folder of the owner, where the service keeps its journal.
    pub home: PathBuf,
}

const FIRST_PAUSE: Duration = Duration::from_millis(250);
const LONGEST_PAUSE: Duration = Duration::from_secs(30);
/// A service that has worked for so long did not fail at its start.
const STEADY: Duration = Duration::from_secs(60);
const EXIT_LIMIT: Duration = Duration::from_secs(3);

/// Keeps one service running. The next one starts only after the last one is gone, so the journal has one owner.
pub async fn supervise(launch: &Launch, service: &Arc<Service>) {
    let mut pause = FIRST_PAUSE;
    loop {
        let started = Instant::now();
        // On Windows a virus scanner can hold this call for seconds, and agents connect in the meantime.
        let starting = launch.clone();
        let child = spawn_blocking(move || starting.start())
            .await
            .unwrap_or_else(|error| Err(error.into()));
        match child {
            Ok(mut child) => {
                if let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) {
                    service.talk(output, input).await;
                }
                end(child).await;
            }
            Err(error) => {
                eprintln!("The wallet service does not start: {error}");
                service.native.window.service_lost();
            }
        }
        if started.elapsed() > STEADY {
            pause = FIRST_PAUSE;
        }
        sleep(pause).await;
        pause = (pause * 2).min(LONGEST_PAUSE);
    }
}

/// It ends by itself when its stdin does.
async fn end(mut child: Child) {
    if timeout(EXIT_LIMIT, child.wait()).await.is_err() {
        // Fails only when the process is already gone.
        let _ = child.kill().await;
    }
}

impl Launch {
    fn start(&self) -> std::io::Result<Child> {
        let mut command = Command::new(&self.node);
        command
            // Otherwise another program of the user could open the debugger of Node with a signal.
            .arg("--disable-sigusr1")
            .arg(&self.script)
            .current_dir(&self.home)
            // `NODE_OPTIONS` and others could load foreign code, so nothing passes that is not named here.
            .env_clear()
            .env("HOME", &self.home)
            .env("USERPROFILE", &self.home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true);
        for name in ["SystemRoot", "TMPDIR", "TEMP", "TMP"] {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        command.spawn()
    }
}
