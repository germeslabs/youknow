//! EXPLORATION: prints what another program of the same user can do. Replaced by assertions in the next commit.
#![cfg(target_os = "macos")]

#[allow(dead_code)]
mod support;

use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

use support::{folder_for_child, signed_copy};
use tempfile::TempDir;
use youknow_wallet_store_macos::presence::{Operation, OwnerCheck};

fn attempt(seconds: u64, program: &str, arguments: &[&str]) -> String {
    let start = Instant::now();
    let mut child = match Command::new(program)
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => return format!("cannot start: {error}"),
    };
    let (mut out, mut err) = (child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let out = std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = out.read_to_end(&mut text);
        String::from_utf8_lossy(&text).into_owned()
    });
    let err = std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = err.read_to_end(&mut text);
        String::from_utf8_lossy(&text).into_owned()
    });
    let status = loop {
        if let Some(status) = child.try_wait().unwrap() {
            break format!("{status}");
        }
        if start.elapsed() > Duration::from_secs(seconds) {
            let _ = child.kill();
            let _ = child.wait();
            break "STILL WAITING, killed".to_owned();
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    format!(
        "[{status}] {} | {}",
        out.join().unwrap(),
        err.join().unwrap()
    )
}

fn shell(seconds: u64, script: &str) -> String {
    attempt(seconds, "/bin/bash", &["-c", script])
}

struct Victim(Child, String, u32);
impl Drop for Victim {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn victim(program: &Path, folder: &Path) -> Victim {
    let mut child = Command::new(program)
        .args([
            "--ignored",
            "--exact",
            "child_holds_a_marker",
            "--nocapture",
        ])
        .env("YOUKNOW_TEST_FOLDER", folder)
        .env("CDP_MARKER", "environment-marker")
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let address = lines
        .find_map(|line| line.unwrap().split("address ").nth(1).map(str::to_owned))
        .unwrap_or_default();
    let id = child.id();
    Victim(child, address, id)
}

#[test]
#[ignore = "started by another test"]
fn child_holds_a_marker() {
    if folder_for_child().is_none() {
        return;
    }
    let marker = format!("memory-marker-{}\0", u64::from(std::process::id()) * 7919);
    println!("address {:p}", marker.as_ptr());
    std::thread::sleep(Duration::from_secs(60));
    std::hint::black_box(&marker);
}

#[test]
#[ignore = "started by another test"]
fn child_asks_the_owner() {
    if folder_for_child().is_none() {
        return;
    }
    let (check, _canceller) = OwnerCheck::new(Operation {
        request_id: "test".to_owned(),
        generation: 1,
        digest: [1; 32],
    });
    let start = Instant::now();
    let answer = check.ask(
        "run an automatic test",
        SystemTime::now() + Duration::from_secs(20),
    );
    println!("ANSWER {answer:?} after {:?}", start.elapsed());
}

#[test]
fn explore() {
    let mut report = String::new();
    let mut note = |name: &str, text: String| {
        report.push_str(&format!("\n=== {name}\n{}\n", text.trim()));
    };
    note(
        "system",
        shell(
            20,
            "sw_vers; csrutil status; DevToolsSecurity -status; id; node --version; which node; codesign -d --entitlements - --verbose=2 \"$(which node)\" 2>&1 | head -40; launchctl managername",
        ),
    );

    let folder = TempDir::new().unwrap();
    let debug = folder.path().join("debug.plist");
    std::fs::write(&debug, r#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>com.apple.security.get-task-allow</key><true/></dict></plist>"#).unwrap();
    std::fs::write(folder.path().join("inject.c"), "#include <stdio.h>\n__attribute__((constructor)) static void run(void) { fputs(\"INJECTED\\n\", stderr); }\n").unwrap();
    let dir = folder.path().display().to_string();
    note(
        "dylib",
        shell(
            60,
            &format!("cc -dynamiclib -o {dir}/inject.dylib {dir}/inject.c"),
        ),
    );
    let debug = debug.to_str().unwrap().to_owned();
    let programs = [
        ("plain", vec![]),
        ("hardened", vec!["--options", "runtime"]),
        (
            "hardened-debuggable",
            vec!["--options", "runtime", "--entitlements", debug.as_str()],
        ),
    ];
    for (name, options) in &programs {
        let program = signed_copy(folder.path(), name, options);
        let victim = victim(&program, folder.path());
        let id = victim.2;
        note(
            &format!("{name}: expected memory"),
            format!("memory-marker-{}", u64::from(id) * 7919),
        );
        note(
            &format!("{name}: environment"),
            shell(
                10,
                &format!(
                    "ps eww -p {id} -o command= | tr ' ' '\\n' | grep -E 'MARKER|FOLDER' || echo hidden"
                ),
            ),
        );
        note(
            &format!("{name}: lldb"),
            attempt(
                60,
                "lldb",
                &[
                    "--batch",
                    "-p",
                    &id.to_string(),
                    "-o",
                    &format!("x/s {}", victim.1),
                    "-o",
                    "detach",
                ],
            ),
        );
        note(
            &format!("{name}: injection"),
            shell(
                20,
                &format!(
                    "DYLD_INSERT_LIBRARIES={dir}/inject.dylib {} --list 2>&1 | head -4",
                    program.display()
                ),
            ),
        );
    }

    for (name, flag) in [
        ("node", ""),
        ("node without the signal", "--disable-sigusr1"),
    ] {
        let mut arguments = vec!["-e", "setTimeout(() => {}, 60000)"];
        if !flag.is_empty() {
            arguments.insert(0, flag);
        }
        let Ok(mut node) = Command::new("node")
            .args(&arguments)
            .env("CDP_MARKER", "environment-marker")
            .stderr(Stdio::null())
            .spawn()
        else {
            continue;
        };
        std::thread::sleep(Duration::from_secs(1));
        let id = node.id();
        note(
            &format!("{name}: environment"),
            shell(
                10,
                &format!("ps eww -p {id} -o command= | tr ' ' '\\n' | grep MARKER || echo hidden"),
            ),
        );
        note(
            &format!("{name}: signal"),
            shell(
                15,
                &format!(
                    r#"kill -USR1 {id}; sleep 1; node -e '
fetch("http://127.0.0.1:9229/json").then((r) => r.json()).then(([t]) => {{
  const s = new WebSocket(t.webSocketDebuggerUrl);
  s.onopen = () => s.send(JSON.stringify({{ id: 1, method: "Runtime.evaluate", params: {{ expression: "process.env.CDP_MARKER" }} }}));
  s.onmessage = (m) => {{ console.log(m.data); process.exit(0); }};
}}).catch((e) => {{ console.log("no inspector", String(e.cause ?? e)); }})'"#
                ),
            ),
        );
        note(
            &format!("{name}: still running"),
            format!("{:?}", node.try_wait()),
        );
        note(
            &format!("{name}: attach"),
            attempt(
                40,
                "lldb",
                &[
                    "--batch",
                    "-p",
                    &id.to_string(),
                    "-o",
                    "process status",
                    "-o",
                    "detach",
                ],
            ),
        );
        let _ = node.kill();
        let _ = node.wait();
    }

    for (name, script) in [
        ("look", "sleep 1"),
        (
            "wrong password",
            r#"osascript -e 'tell application "System Events" to keystroke "wrong"' -e 'tell application "System Events" to key code 36' 2>&1"#,
        ),
        (
            "escape",
            r#"osascript -e 'tell application "System Events" to key code 53' 2>&1"#,
        ),
    ] {
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--ignored",
                "--exact",
                "child_asks_the_owner",
                "--nocapture",
            ])
            .env("YOUKNOW_TEST_FOLDER", folder.path())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        std::thread::sleep(Duration::from_secs(4));
        if name == "look" {
            note(
                "prompt: processes",
                shell(
                    15,
                    r#"osascript -e 'tell application "System Events" to get {name, count of windows} of (every process whose (count of windows) > 0)' 2>&1; ps ax -o comm= | grep -i -E 'coreauth|SecurityAgent|LocalAuth'"#,
                ),
            );
            for process in [
                "coreautha",
                "SecurityAgent",
                "LocalAuthenticationRemoteService",
            ] {
                note(
                    &format!("prompt: {process}"),
                    attempt(
                        15,
                        "osascript",
                        &[
                            "-e",
                            &format!(
                                r#"tell application "System Events" to tell process "{process}" to get entire contents of window 1"#
                            ),
                        ],
                    ),
                );
            }
            note(
                "prompt: picture",
                shell(
                    20,
                    &format!(
                        "screencapture -x {dir}/s.png && sips -Z 560 -s format jpeg -s formatOptions 40 {dir}/s.png --out {dir}/s.jpg >/dev/null && base64 -i {dir}/s.jpg"
                    ),
                ),
            );
        }
        note(&format!("prompt: {name}"), shell(15, script));
        let mut text = String::new();
        child
            .stdout
            .take()
            .unwrap()
            .read_to_string(&mut text)
            .unwrap();
        let _ = child.wait();
        note(
            &format!("prompt: {name}: answer"),
            text.lines()
                .filter(|line| line.contains("ANSWER"))
                .collect(),
        );
    }

    note(
        "keychain: by another program",
        shell(
            40,
            &format!(
                r#"
K={dir}/t.keychain-db; security create-keychain -p made-up $K; security set-keychain-settings $K; security unlock-keychain -p made-up $K
cp /usr/bin/security /tmp/x 2>/dev/null
security add-generic-password -s marker -a marker -w keychain-marker -T /usr/bin/true $K
security find-generic-password -s marker -w $K & P=$!
sleep 4; kill -0 $P 2>/dev/null && echo 'waits for the user'
osascript -e 'tell application "System Events" to tell process "SecurityAgent" to get entire contents of window 1' 2>&1
osascript -e 'tell application "System Events" to tell process "SecurityAgent" to click button "Allow" of window 1' 2>&1
sleep 3; kill -0 $P 2>/dev/null && echo 'still waits'
osascript -e 'tell application "System Events" to key code 53' 2>&1
sleep 2; kill $P 2>/dev/null; echo end
security delete-keychain $K"#
            ),
        ),
    );
    panic!("{report}");
}
