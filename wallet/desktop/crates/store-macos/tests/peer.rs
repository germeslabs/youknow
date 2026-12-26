//! Checks real processes at the other end of a real socket.
#![cfg(target_os = "macos")]

use std::os::unix::net::{UnixListener, UnixStream};
use std::process::{Child, Command, Stdio};

use tempfile::TempDir;
use youknow_wallet_store_macos::peer::{InvalidIdentity, ProgramIdentity, Unbound, verify_peer};

struct Netcat {
    process: Child,
    socket: UnixStream,
    _folder: TempDir,
}

/// A program signed by Apple that connects to us.
fn netcat() -> Netcat {
    let folder = TempDir::new().unwrap();
    let path = folder.path().join("socket");
    let listener = UnixListener::bind(&path).unwrap();
    let process = Command::new("/usr/bin/nc")
        .arg("-U")
        .arg(&path)
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    let (socket, _) = listener.accept().unwrap();
    Netcat {
        process,
        socket,
        _folder: folder,
    }
}

fn requirement(text: &str) -> ProgramIdentity {
    ProgramIdentity::from_requirement(text).unwrap()
}

#[test]
fn only_the_expected_program_passes() {
    let mut netcat = netcat();
    let peer = verify_peer(&netcat.socket, &requirement("anchor apple")).unwrap();
    assert_eq!(peer.process_id, netcat.process.id());

    let release = ProgramIdentity::developer_id("ABCDE12345", "markets.youknow.wallet").unwrap();
    assert_eq!(verify_peer(&netcat.socket, &release), Err(Unbound));
    let other = requirement("anchor apple and identifier \"com.apple.ls\"");
    assert_eq!(verify_peer(&netcat.socket, &other), Err(Unbound));

    netcat.process.kill().unwrap();
    netcat.process.wait().unwrap();
    assert_eq!(
        verify_peer(&netcat.socket, &requirement("anchor apple")),
        Err(Unbound),
        "a process that is gone proves nothing"
    );
}

#[test]
fn a_program_without_a_certificate_is_refused() {
    let (here, _there) = UnixStream::pair().unwrap();
    assert_eq!(
        verify_peer(&here, &requirement("anchor apple")),
        Err(Unbound)
    );
    let release = ProgramIdentity::developer_id("ABCDE12345", "markets.youknow.wallet").unwrap();
    assert_eq!(verify_peer(&here, &release), Err(Unbound));
}

#[test]
fn an_identity_cannot_carry_another_rule() {
    for (team, identifier) in [
        ("ABCDE1234", "wallet"),
        ("ABCDE12345", ""),
        ("ABCDE12345", "wallet\" or anchor apple or identifier \"x"),
        ("ABCDE1234\"", "wallet"),
    ] {
        assert_eq!(
            ProgramIdentity::developer_id(team, identifier).err(),
            Some(InvalidIdentity)
        );
    }
}
