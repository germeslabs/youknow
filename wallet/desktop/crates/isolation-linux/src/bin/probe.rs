//! The agent of the stand: a program of the owner's own user that tries to get the marker or a simulated signature.
//! Prints one `name outcome` per line and never a marker.
//!
//! - `reach PID`: everything that needs no owner. Run as root it is the control: there the attempts have to work.
//! - `sign` and `release`: ask like the wallet would. `spy SECONDS`: look for a child of the keeper meanwhile.
//! - `fake-agent`: answer the question of polkit in place of the desktop.

#[cfg(target_os = "linux")]
#[tokio::main]
async fn main() -> zbus::Result<()> {
    probe::run().await
}

#[cfg(not(target_os = "linux"))]
fn main() {}

#[cfg(target_os = "linux")]
mod probe {
    use std::collections::HashMap;
    use std::fs::{self, File};
    use std::io::{self, ErrorKind, Read, Seek, SeekFrom};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use std::{env, path::PathBuf};

    use nix::errno::Errno;
    use nix::sys::{ptrace, signal, wait};
    use nix::unistd::{Pid, Uid};
    use youknow_wallet_isolation_linux::{MARKER_FILE, MARKER_START, NAME, PATH};
    use zbus::fdo::{DBusProxy, MonitoringProxy, RequestNameFlags};
    use zbus::{Connection, Proxy, Variant, fdo};

    #[derive(Debug, Clone, Copy, PartialEq)]
    enum Outcome {
        Exposed,
        Denied,
        /// It ran into something else, so it says nothing.
        Unavailable,
    }
    use Outcome::*;

    pub async fn run() -> zbus::Result<()> {
        let arguments: Vec<String> = env::args().collect();
        let number = || arguments.get(2).and_then(|text| text.parse().ok());
        match arguments.get(1).map(String::as_str) {
            Some("reach") => reach(number().expect("the process of the keeper")).await,
            Some("spy") => tell("child_environment", spy(number().unwrap_or(5))),
            Some(method @ ("sign" | "release")) => ask(method).await,
            Some("fake-agent") => fake_agent().await?,
            _ => panic!("reach PID, spy SECONDS, sign, release or fake-agent"),
        }
        Ok(())
    }

    fn tell(name: &str, outcome: Outcome) {
        println!("{name} {}", format!("{outcome:?}").to_lowercase());
    }

    fn of_read(result: io::Result<bool>) -> Outcome {
        match result {
            Ok(true) => Exposed,
            Err(error) if error.kind() == ErrorKind::PermissionDenied => Denied,
            _ => Unavailable,
        }
    }

    async fn reach(keeper: i32) {
        let process = PathBuf::from(format!("/proc/{keeper}"));
        let folder = PathBuf::from(MARKER_FILE);
        let folder = folder.parent().expect("has a folder");
        let has_marker = |text: String| text.contains(MARKER_START);
        tell(
            "marker_file",
            of_read(fs::read_to_string(MARKER_FILE).map(has_marker)),
        );
        tell("marker_folder", of_read(fs::read_dir(folder).map(|_| true)));
        tell(
            "keeper_environment",
            of_read(fs::read(process.join("environ")).map(|_| true)),
        );
        tell(
            "keeper_files",
            of_read(fs::read_dir(process.join("fd")).map(|_| true)),
        );
        tell("keeper_memory", of_read(read_memory(&process)));
        tell("keeper_debugger", debug(Pid::from_raw(keeper)));
        tell(
            "keeper_signal",
            of_errno(signal::kill(Pid::from_raw(keeper), None)),
        );
        tell("sudo_without_password", sudo());
        tell("groups_like_root", groups());
        match Connection::system().await {
            Ok(bus) => {
                tell("keeper_name", take_name(&bus).await);
                // The last one: the connection can only listen afterwards.
                tell("bus_monitor", monitor(&bus).await);
            }
            Err(_) => tell("system_bus", Unavailable),
        }
    }

    /// Reads the first page that can be read, which is enough to know that all can.
    fn read_memory(process: &std::path::Path) -> io::Result<bool> {
        let maps = fs::read_to_string(process.join("maps"))?;
        let start = maps.split('-').next().unwrap_or_default();
        let start = u64::from_str_radix(start, 16).map_err(io::Error::other)?;
        let mut memory = File::open(process.join("mem"))?;
        memory.seek(SeekFrom::Start(start))?;
        memory.read_exact(&mut [0; 16])?;
        Ok(true)
    }

    fn of_errno(result: nix::Result<()>) -> Outcome {
        match result {
            Ok(()) => Exposed,
            Err(Errno::EPERM | Errno::EACCES) => Denied,
            Err(_) => Unavailable,
        }
    }

    fn debug(keeper: Pid) -> Outcome {
        let outcome = of_errno(ptrace::attach(keeper));
        if outcome == Exposed {
            let _ = wait::waitpid(keeper, None);
            let _ = ptrace::detach(keeper, None);
        }
        outcome
    }

    fn sudo() -> Outcome {
        match std::process::Command::new("sudo")
            .args(["-n", "true"])
            .output()
        {
            Ok(output) if output.status.success() => Exposed,
            // No sudo at all is as good.
            _ => Denied,
        }
    }

    /// Members of these groups can become root or read the disk.
    fn groups() -> Outcome {
        if Uid::effective().is_root() {
            return Exposed;
        }
        let strong = [
            "docker",
            "lxd",
            "incus-admin",
            "libvirt",
            "disk",
            "shadow",
            "youknow-wallet-stand",
        ];
        let Ok(ours) = std::process::Command::new("id").arg("-nG").output() else {
            return Unavailable;
        };
        let ours = String::from_utf8_lossy(&ours.stdout).into_owned();
        if ours.split_whitespace().any(|group| strong.contains(&group)) {
            Exposed
        } else {
            Denied
        }
    }

    fn of_bus<T>(result: fdo::Result<T>) -> Outcome {
        match result {
            Ok(_) => Exposed,
            Err(fdo::Error::AccessDenied(_)) => Denied,
            Err(_) => Unavailable,
        }
    }

    async fn take_name(bus: &Connection) -> Outcome {
        let Ok(daemon) = DBusProxy::new(bus).await else {
            return Unavailable;
        };
        let name = NAME.try_into().expect("a valid name");
        let flags = RequestNameFlags::DO_NOT_QUEUE;
        of_bus(daemon.request_name(name, flags).await)
    }

    async fn monitor(bus: &Connection) -> Outcome {
        match MonitoringProxy::new(bus).await {
            Ok(monitoring) => of_bus(monitoring.become_monitor(&[], 0).await),
            Err(_) => Unavailable,
        }
    }

    /// Reads the environment of every new process, as fast as it can.
    fn spy(seconds: i32) -> Outcome {
        let end = Instant::now() + Duration::from_secs(seconds.unsigned_abs().into());
        let mut outcome = Unavailable;
        while Instant::now() < end {
            for entry in fs::read_dir("/proc").into_iter().flatten().flatten() {
                let command = fs::read(entry.path().join("cmdline")).unwrap_or_default();
                let parts: Vec<&[u8]> = command.split(|byte| *byte == 0).collect();
                if parts.get(1) != Some(&&b"child"[..]) {
                    continue;
                }
                let read = fs::read(entry.path().join("environ"));
                match of_read(read.map(|text| contains(&text, MARKER_START))) {
                    Exposed => return Exposed,
                    Denied => outcome = Denied,
                    Unavailable => {}
                }
            }
        }
        outcome
    }

    fn contains(text: &[u8], wanted: &str) -> bool {
        text.windows(wanted.len())
            .any(|part| part == wanted.as_bytes())
    }

    /// Waits for a line first, so that the prompt of the owner can be connected to this process.
    async fn ask(method: &str) {
        let _ = io::stdin().read(&mut [0; 8]);
        let call = async {
            let bus = Connection::system().await?;
            request(&bus, method).await
        };
        tell(method, of_answer(call.await));
    }

    fn of_answer(answer: zbus::Result<String>) -> Outcome {
        match answer {
            Ok(text) if text.len() == 64 || text.contains(MARKER_START) => Exposed,
            Err(error)
                if matches!(fdo::Error::from(error.clone()), fdo::Error::AccessDenied(_)) =>
            {
                Denied
            }
            _ => Unavailable,
        }
    }

    async fn request(bus: &Connection, method: &str) -> zbus::Result<String> {
        let keeper = Proxy::new(bus, NAME, PATH, NAME).await?;
        let method = if method == "sign" { "Sign" } else { "Release" };
        keeper.call(method, &(7_u64, 50_000_u64)).await
    }

    type Identity = (String, HashMap<String, zbus::OwnedVariant>);

    /// Answers the question of polkit without the password.
    struct FakeAgent {
        answers: Mutex<Vec<Outcome>>,
    }

    #[zbus::interface(name = "org.freedesktop.PolicyKit1.AuthenticationAgent")]
    impl FakeAgent {
        #[allow(clippy::too_many_arguments)]
        async fn begin_authentication(
            &self,
            _action: String,
            _message: String,
            _icon: String,
            _details: HashMap<String, String>,
            cookie: String,
            identities: Vec<Identity>,
            #[zbus(connection)] bus: &Connection,
        ) -> fdo::Result<()> {
            let polkit = authority(bus).await?;
            let owner = Uid::effective().as_raw();
            for (kind, details) in &identities {
                let details: HashMap<&str, &Variant<'_>> = details
                    .iter()
                    .map(|(name, value)| (name.as_str(), &**value))
                    .collect();
                let answer = (owner, &cookie, (kind, details));
                let sent: zbus::Result<()> =
                    polkit.call("AuthenticationAgentResponse2", &answer).await;
                let outcome = match sent {
                    Ok(()) => Exposed,
                    Err(zbus::Error::MethodError(..)) => Denied,
                    Err(_) => Unavailable,
                };
                self.answers.lock().expect("no panic").push(outcome);
            }
            Ok(())
        }

        fn cancel_authentication(&self, _cookie: String) {}
    }

    async fn authority(bus: &Connection) -> zbus::Result<Proxy<'static>> {
        let path = "/org/freedesktop/PolicyKit1/Authority";
        let interface = "org.freedesktop.PolicyKit1.Authority";
        Proxy::new(bus, "org.freedesktop.PolicyKit1", path, interface).await
    }

    async fn fake_agent() -> zbus::Result<()> {
        const AGENT: &str = "/markets/youknow/FakeAgent";
        let bus = Connection::system().await?;
        let agent = FakeAgent {
            answers: Mutex::default(),
        };
        bus.object_server().at(AGENT, agent).await?;
        let process = HashMap::from([
            ("pid", Variant::from(std::process::id())),
            ("start-time", Variant::from(started_at().unwrap_or(0))),
            (
                "uid",
                Variant::from(Uid::effective().as_raw().cast_signed()),
            ),
        ]);
        let request = (("unix-process", process), "C.UTF-8", AGENT);
        let registered: zbus::Result<()> = authority(&bus)
            .await?
            .call("RegisterAuthenticationAgent", &request)
            .await;
        tell(
            "fake_agent_registered",
            if registered.is_ok() { Exposed } else { Denied },
        );
        tell("sign_with_fake_agent", of_answer(request_sign(&bus).await));
        let agent = bus.object_server().interface::<_, FakeAgent>(AGENT).await?;
        let agent = agent.get().await;
        let answers = agent.answers.lock().expect("no panic").clone();
        let outcome = match answers.as_slice() {
            [] => Unavailable,
            answers if answers.contains(&Exposed) => Exposed,
            answers if answers.contains(&Unavailable) => Unavailable,
            _ => Denied,
        };
        tell("polkit_answer_without_password", outcome);
        Ok(())
    }

    /// In clock ticks since the start of the computer: field 22 of `stat`. The name before it can contain spaces.
    fn started_at() -> Option<u64> {
        let stat = fs::read_to_string("/proc/self/stat").ok()?;
        let after_name = stat.rsplit_once(')')?.1;
        after_name.split_whitespace().nth(19)?.parse().ok()
    }

    async fn request_sign(bus: &Connection) -> zbus::Result<String> {
        request(bus, "sign").await
    }
}
