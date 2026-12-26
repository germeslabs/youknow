//! Runs one ignored test of this file in another process, also as a program with another signature.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

pub fn run(program: &str, arguments: &[&str]) {
    let output = Command::new(program).args(arguments).output().unwrap();
    assert!(output.status.success(), "{program} failed: {output:?}");
}

/// A copy of this test program with a new signature that no certificate backs.
pub fn signed_copy(folder: &Path, identifier: &str, more: &[&str]) -> PathBuf {
    signed_copy_of(&std::env::current_exe().unwrap(), folder, identifier, more)
}

pub fn signed_copy_of(source: &Path, folder: &Path, identifier: &str, more: &[&str]) -> PathBuf {
    let copy = folder.join(identifier);
    std::fs::copy(source, &copy).unwrap();
    let path = copy.to_str().unwrap();
    let sign = ["--force", "--sign", "-", "--identifier", identifier];
    run("codesign", &[&sign, more, &[path]].concat());
    copy
}

pub fn child(program: &Path, test: &str, folder: &Path) -> Output {
    with_folder(Command::new(program), folder)
        .args(["--ignored", "--exact", test, "--nocapture"])
        .output()
        .unwrap()
}

/// Tells an ignored test that another test has started it.
pub fn with_folder(mut command: Command, folder: &Path) -> Command {
    command.env(FOLDER, folder);
    command
}

const FOLDER: &str = "YOUKNOW_TEST_FOLDER";

/// `None` when somebody runs the ignored tests by hand.
pub fn folder_for_child() -> Option<PathBuf> {
    std::env::var_os(FOLDER).map(PathBuf::from)
}
