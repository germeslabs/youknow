//! What another program of the same user can do to ours. Only made-up markers.
//!
//! The Macs of GitHub Actions run without System Integrity Protection, so they cannot show what the hardened runtime
//! protects. The test for it is started by a person on an ordinary Mac and needs no Apple certificate.
#![cfg(target_os = "macos")]

mod support;

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, SystemTime};

use support::{child, folder_for_child, run, signed_copy, signed_copy_of, with_folder};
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

/// Prints a line when it is loaded into a program.
fn library_to_inject(folder: &Path) -> PathBuf {
    let source = folder.join("inject.c");
    let library = folder.join("inject.dylib");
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
    library
}

fn is_injected(program: &Path, argument: &str, library: &Path) -> bool {
    let started = Command::new(program)
        .arg(argument)
        .env("DYLD_INSERT_LIBRARIES", library)
        .output()
        .unwrap();
    String::from_utf8_lossy(&started.stdout).contains("INJECTED")
}

fn require_system_integrity_protection() {
    assert!(
        output("csrutil", &["status"]).contains("enabled"),
        "without System Integrity Protection the result means nothing"
    );
    println!(
        "macOS {}{} {}",
        output("sw_vers", &["-productVersion"]),
        std::env::consts::ARCH,
        output("sysctl", &["hw.optional.arm64", "sysctl.proc_translated"])
    );
}

/// `cargo test -p youknow-wallet-store-macos --test isolation -- --ignored --nocapture --test-threads=1 by_hand`. macOS
/// can ask for the permission to use developer tools: allow it, because an agent may have it too.
#[test]
#[ignore = "needs a Mac with System Integrity Protection"]
fn by_hand_the_hardened_runtime_keeps_other_programs_out() {
    require_system_integrity_protection();
    let folder = TempDir::new().unwrap();
    let library = library_to_inject(folder.path());

    let reach = |name: &str, options: &[&str]| {
        let program = signed_copy(folder.path(), name, options);
        let victim = Victim::start(&program, folder.path());
        let reached = (
            victim.memory_is_readable(),
            is_injected(&program, "--list", &library),
        );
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

/// Compiles a hot function and WebAssembly, because both need the memory that the hardened runtime restricts.
const NODE_SCRIPT: &str = "
let sum = 0;
const add = (a, b) => (a + b) | 0;
for (let i = 0; i < 1e7; i++) sum = add(sum, i);
const wasm = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 4, 1, 2, 0, 11];
new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(wasm))).exports.f();
console.log('ready');
setTimeout(() => {}, 120000);
";

/// (a debugger attaches, a library is loaded), or `None` when Node does not run with this signature.
fn reach_node(program: &Path, library: &Path) -> Option<(bool, bool)> {
    let mut node = Command::new(program)
        .args(["--disable-sigusr1", "-e", NODE_SCRIPT])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let is_ready = BufReader::new(node.stdout.take().unwrap())
        .lines()
        .any(|line| line.is_ok_and(|line| line == "ready"));
    let reached = is_ready.then(|| {
        let id = node.id().to_string();
        let shown = output("lldb", &["--batch", "-p", &id, "-o", "detach"]);
        (
            shown.contains(&format!("Process {id} stopped")),
            is_injected(program, "--version", library),
        )
    });
    let _ = node.kill();
    let _ = node.wait();
    reached
}

/// The Node that gets the credentials of Coinbase's CLI. The build of nodejs.org has the hardened runtime, but also
/// entitlements that open it again, so we have to sign a copy with fewer of them.
#[test]
#[ignore = "needs a Mac with System Integrity Protection and Node from nodejs.org"]
fn by_hand_a_node_with_our_signature_keeps_other_programs_out() {
    require_system_integrity_protection();
    let official = PathBuf::from(output("node", &["-p", "process.execPath"]).trim());
    let signature = Command::new("codesign")
        .args(["-d", "--verbose=2"])
        .arg(&official)
        .output()
        .unwrap();
    assert!(
        String::from_utf8_lossy(&signature.stderr).contains("TeamIdentifier=HX7739G8FX"),
        "{} is not the build of nodejs.org",
        official.display()
    );
    let folder = TempDir::new().unwrap();
    let library = library_to_inject(folder.path());

    let ordinary = signed_copy_of(&official, folder.path(), "ordinary", &[]);
    let reached = reach_node(&ordinary, &library);
    println!("ordinary (debugger, injected library): {reached:?}");
    assert_eq!(
        reached,
        Some((true, true)),
        "the attempts have to work on an unprotected program, or they prove nothing"
    );
    println!("nodejs.org: {:?}", reach_node(&official, &library));

    let ours = ["allow-jit", "allow-unsigned-executable-memory"].map(|entitlement| {
        let file = folder.path().join(format!("{entitlement}.plist"));
        std::fs::write(
            &file,
            format!(
                r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>com.apple.security.cs.{entitlement}</key><true/></dict></plist>
"#
            ),
        )
        .unwrap();
        let options = [
            "--options",
            "runtime",
            "--entitlements",
            file.to_str().unwrap(),
        ];
        let program = signed_copy_of(&official, folder.path(), entitlement, &options);
        let reached = reach_node(&program, &library);
        println!("{entitlement}: {reached:?}");
        reached
    });
    assert!(
        ours.iter().any(Option::is_some),
        "Node runs with neither entitlement"
    );
    for reached in ours.into_iter().flatten() {
        assert_eq!(reached, (false, false));
    }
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
