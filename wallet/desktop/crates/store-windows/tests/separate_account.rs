//! Measures what a program of the ordinary user reaches when the secret belongs to the same user, and when it belongs to a
//! Windows service with an account of its own. The second is the protection that `docs/specs/wallet/w07-windows.md` proposes.
#![cfg(windows)]

use std::io::Write;
use std::process::Command;

const TARGETS: [&str; 6] = [
    "credential",
    "file",
    "memory",
    "child-environment",
    "code-injection",
    "program-folder",
];

#[test]
fn a_service_account_keeps_the_secret_from_programs_of_the_user() {
    if std::env::var_os("GITHUB_ACTIONS").is_none() {
        eprintln!("Skipped: it creates a user and a service, so it runs only on a build server.");
        return;
    }
    let script = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/separate-account/run.ps1"
    );
    let outcome = Command::new("powershell.exe")
        // The test may be started from PowerShell 7, whose modules do not fit this one.
        .env_remove("PSModulePath")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script])
        .output()
        .unwrap();
    let output = String::from_utf8_lossy(&outcome.stdout);
    // Past the capture of the test runner: the lines are the evidence and belong into the log of a passed run too.
    let _ = writeln!(std::io::stdout(), "\n{output}");
    assert!(
        outcome.status.success(),
        "{output}\n{}",
        String::from_utf8_lossy(&outcome.stderr)
    );
    let result = |case: &str, target: &str| {
        let start = format!("{case} {target} ");
        output
            .lines()
            .find_map(|line| line.strip_prefix(&start))
            .unwrap_or_else(|| panic!("no result for {case} {target}"))
            .to_owned()
    };
    for target in TARGETS {
        assert_eq!(
            result("same", target),
            "reached",
            "the probe works: {target}"
        );
        assert!(
            result("service", target).starts_with("refused"),
            "{target} is closed"
        );
    }
    assert!(result("service", "service-settings").starts_with("refused"));
    assert!(
        !output.contains("credential-not-stored"),
        "both accounts can use the Credential Manager"
    );
}
