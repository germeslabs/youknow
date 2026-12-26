//! What another program of the same user can do to ours. Only made-up markers.
//!
//! The Macs of GitHub Actions run without System Integrity Protection, so they cannot show what the hardened runtime
//! protects. The test for it is started by a person on an ordinary Mac and needs no Apple certificate.
#![cfg(target_os = "macos")]

mod support;

use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, SystemTime};

use support::{child, folder_for_child, run, signed_copy, with_folder};
use tempfile::TempDir;
use youknow_wallet_store_macos::presence::{Operation, OwnerCheck, PresenceError};

const ENVIRONMENT_MARKER: &str = "environment-marker";

/// Not in the program file: a debugger can show it only by reading the memory of this very process.
fn memory_marker(process_id: u32) -> String {
    format!("memory-marker-{}", u64::from(process_id) * 7919)
}

struct Victim {
    process: Child,
    address: String,
}

impl Victim {
    fn start(program: &Path, folder: &Path) -> Self {
        let mut process = with_folder(Command::new(program), folder)
            .args([
                "--ignored",
                "--exact",
                "child_holds_a_marker",
                "--nocapture",
            ])
            .env("MARKER", ENVIRONMENT_MARKER)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let address = BufReader::new(process.stdout.take().unwrap())
            .lines()
            .find_map(|line| line.unwrap().split("address ").nth(1).map(str::to_owned))
            .unwrap();
        Self { process, address }
    }

    fn memory_is_readable(&self) -> bool {
        let id = self.process.id();
        let read = format!("x/s {}", self.address);
        let shown = output(
            "lldb",
            &[
                "--batch",
                "-p",
                &id.to_string(),
                "-o",
                &read,
                "-o",
                "detach",
            ],
        );
        shown.contains(&memory_marker(id))
    }

    fn environment_is_readable(&self) -> bool {
        let id = self.process.id().to_string();
        output("ps", &["eww", "-p", &id]).contains(ENVIRONMENT_MARKER)
    }
}

impl Drop for Victim {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

fn output(program: &str, arguments: &[&str]) -> String {
    let output = Command::new(program)
        .args(arguments)
        .stdin(Stdio::null())
        .output()
        .unwrap();
    String::from_utf8_lossy(&output.stdout).into_owned()
}

#[test]
#[ignore = "started by another test"]
fn child_holds_a_marker() {
    if folder_for_child().is_none() {
        return;
    }
    let marker = format!("{}\0", memory_marker(std::process::id()));
    println!("address {:p}", marker.as_ptr());
    std::thread::sleep(Duration::from_secs(120));
    std::hint::black_box(&marker);
}

/// `cargo test -p youknow-wallet-store-macos --test isolation -- --ignored --nocapture by_hand`. macOS can ask for the
/// permission to use developer tools: allow it, because an agent may have it too.
#[test]
#[ignore = "needs a Mac with System Integrity Protection"]
fn by_hand_the_hardened_runtime_keeps_other_programs_out() {
    assert!(
        output("csrutil", &["status"]).contains("enabled"),
        "without System Integrity Protection the result means nothing"
    );
    let folder = TempDir::new().unwrap();
    let source = folder.path().join("inject.c");
    let library = folder.path().join("inject.dylib");
    std::fs::write(
        &source,
        "#include <stdio.h>\n__attribute__((constructor)) static void run(void) { puts(\"INJECTED\"); }\n",
    )
    .unwrap();
    let paths = [&library, &source].map(|path| path.to_str().unwrap());
    // Under Rosetta the compiler could build for the other processor.
    let processor = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        other => other,
    };
    run(
        "cc",
        &["-arch", processor, "-dynamiclib", "-o", paths[0], paths[1]],
    );
    println!(
        "{processor}{}",
        output("sysctl", &["hw.optional.arm64", "sysctl.proc_translated"])
    );

    let reach = |name: &str, options: &[&str]| {
        let program = signed_copy(folder.path(), name, options);
        let victim = Victim::start(&program, folder.path());
        let started = Command::new(&program)
            .arg("--list")
            .env("DYLD_INSERT_LIBRARIES", &library)
            .output()
            .unwrap();
        let is_injected = String::from_utf8_lossy(&started.stdout).contains("INJECTED");
        let reached = (victim.memory_is_readable(), is_injected);
        println!(
            "{name}: memory {}, injected library {}, environment {}",
            reached.0,
            reached.1,
            victim.environment_is_readable()
        );
        reached
    };
    assert_eq!(
        reach("ordinary", &[]),
        (true, true),
        "the attempts have to work on an unprotected program, or they prove nothing"
    );
    assert_eq!(reach("hardened", &["--options", "runtime"]), (false, false));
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
    let limit = SystemTime::now() + Duration::from_secs(12);
    let answer = check.ask("run an automatic test", limit);
    // `Declined` would mean that macOS has closed the prompt itself after the wrong password.
    assert!(
        matches!(
            answer,
            Err(PresenceError::Expired | PresenceError::Declined)
        ),
        "{answer:?}"
    );
}

/// The keys of another program reach the prompt of macOS, so only the password itself keeps an agent out.
#[test]
fn a_program_that_types_a_wrong_password_is_not_the_owner() {
    // It would type into whatever a person has open.
    if std::env::var_os("GITHUB_ACTIONS").is_none() {
        return;
    }
    let folder = TempDir::new().unwrap();
    std::thread::scope(|scope| {
        let asked = scope.spawn(|| {
            let program = std::env::current_exe().unwrap();
            child(&program, "child_asks_the_owner", folder.path())
        });
        std::thread::sleep(Duration::from_secs(4));
        let script = r#"tell application "System Events" to tell process "coreautha"
set value of text field 1 of window 1 to "a wrong password"
click button "OK" of window 1
end tell"#;
        run("osascript", &["-e", script]);
        let output = asked.join().unwrap();
        assert!(output.status.success(), "{output:?}");
    });
}
