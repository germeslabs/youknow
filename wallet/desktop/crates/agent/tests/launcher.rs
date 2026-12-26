//! The built launcher in a folder that looks like an installation. A script stands in for Node and prints what it was
//! started with.

use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Output},
    sync::{Mutex, PoisonError},
};

/// One test at a time. A program started by one while the other still writes its copy of the launcher would keep that file
/// open, and Linux does not start a file that is open for writing.
static ALONE: Mutex<()> = Mutex::new(());

const NODE: &str = if cfg!(windows) { "node.exe" } else { "node" };

fn install(root: &Path) -> (PathBuf, PathBuf) {
    let (programs, resources) = if cfg!(target_os = "macos") {
        ("Contents/MacOS", "Contents/Resources")
    } else if cfg!(windows) {
        (".", ".")
    } else {
        ("bin", "lib/YouKnow Wallet")
    };
    let runtime = root.join(resources).join("runtime");
    fs::create_dir_all(root.join(programs)).unwrap();
    fs::create_dir_all(&runtime).unwrap();
    let built = Path::new(env!("CARGO_BIN_EXE_youknow-wallet-agent"));
    let launcher = root.join(programs).join(built.file_name().unwrap());
    fs::copy(built, &launcher).unwrap();
    (launcher, runtime)
}

fn text(output: &Output) -> (String, String) {
    (
        String::from_utf8_lossy(&output.stdout).into_owned(),
        String::from_utf8_lossy(&output.stderr).into_owned(),
    )
}

#[cfg(unix)]
#[test]
fn starts_the_installed_server_with_nothing_from_the_client() {
    let _alone = ALONE.lock().unwrap_or_else(PoisonError::into_inner);
    use std::os::unix::fs::PermissionsExt;
    let root = tempfile::Builder::new()
        .prefix("Моя папка $HOME ")
        .tempdir()
        .unwrap();
    let (launcher, runtime) = install(root.path());
    let node = runtime.join(NODE);
    fs::write(&node, "#!/bin/sh\nprintf '%s\\n' \"$@\"\necho ---\nenv\n").unwrap();
    fs::set_permissions(&node, fs::Permissions::from_mode(0o755)).unwrap();

    let output = Command::new(&launcher)
        .args(["--profile", "x-buyer", "--import=/tmp/evil.mjs"])
        .env("NODE_OPTIONS", "--import=/tmp/evil.mjs")
        .env("NODE_TLS_REJECT_UNAUTHORIZED", "0")
        .env("CDP_KEY_SECRET", "marker")
        .env("HOME", "/home/somebody")
        .output()
        .unwrap();
    let (stdout, stderr) = text(&output);
    assert!(output.status.success(), "{stderr}");
    let (arguments, variables) = stdout.split_once("---\n").unwrap();

    let runtime = runtime.canonicalize().unwrap();
    let script = runtime.join("agent.js").display().to_string();
    let arguments: Vec<_> = arguments.lines().collect();
    let at = arguments.iter().position(|one| *one == script).unwrap();
    // Everything of the client comes after the script, where Node does not read options.
    assert_eq!(
        arguments[at + 1..],
        ["--profile", "x-buyer", "--import=/tmp/evil.mjs"]
    );
    assert!(arguments[..at].contains(&"--permission"));
    assert!(arguments[..at].contains(&format!("--allow-fs-read={}", runtime.display()).as_str()));

    // The shell adds the last ones itself.
    let own = ["PWD", "SHLVL", "_", "OLDPWD"];
    let names: Vec<_> = variables
        .lines()
        .filter_map(|line| line.split_once('='))
        .map(|(name, _)| name)
        .filter(|name| !own.contains(name))
        .collect();
    assert_eq!(names, ["HOME"]);
}

#[test]
fn does_not_look_for_another_node() {
    let _alone = ALONE.lock().unwrap_or_else(PoisonError::into_inner);
    let root = tempfile::tempdir().unwrap();
    let (launcher, runtime) = install(root.path());
    fs::write(runtime.join("agent.js"), "").unwrap();
    // There is a Node on the PATH of the test, and there is none in the installation.
    let output = Command::new(&launcher).output().unwrap();
    let (stdout, stderr) = text(&output);
    assert_eq!(output.status.code(), Some(1));
    assert_eq!(stdout, "", "stdout belongs to MCP");
    assert!(stderr.contains("not installed correctly"), "{stderr}");
    assert!(!runtime.join(NODE).exists());

    fs::remove_dir_all(&runtime).unwrap();
    assert_eq!(
        Command::new(&launcher).output().unwrap().status.code(),
        Some(1)
    );
}
