//! Against the messages that TypeScript is tested with, and against a real socket or pipe of this system.

use serde_json::{Value, json};
use std::path::PathBuf;
use youknow_wallet_ipc::*;

fn vectors() -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../tests/vectors/ipc-v1.json");
    serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
}
fn list(vectors: &Value, name: &str) -> Vec<Value> {
    let found = vectors[name].as_array().unwrap().clone();
    assert!(!found.is_empty());
    found
}
fn from_hex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).unwrap())
        .collect()
}

#[tokio::test]
async fn frames_are_those_of_typescript() {
    let vectors = vectors();
    for frame in list(&vectors, "frames") {
        let bytes = from_hex(frame["hex"].as_str().unwrap());
        assert_eq!(
            encode_frame(&frame["json"], MAX_AGENT_FRAME).unwrap(),
            bytes
        );
        assert_eq!(
            read_frame(&mut &bytes[..], MAX_AGENT_FRAME).await.unwrap(),
            frame["json"]
        );
    }
    for frame in list(&vectors, "invalidFrames") {
        let bytes = from_hex(frame["hex"].as_str().unwrap());
        assert!(
            !matches!(
                read_frame(&mut &bytes[..], MAX_AGENT_FRAME).await,
                Ok(_) | Err(FrameError::Closed)
            ),
            "{}",
            frame["name"]
        );
    }
}

/// Every code, state and tool of the TypeScript contract has its twin here. Reading the source is crude, but a code that
/// only one side knows would reach the agent as a broken connection.
#[test]
fn codes_and_states_are_those_of_typescript() {
    let read = |name: &str| {
        let folder =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../src/contracts/public");
        std::fs::read_to_string(folder.join(name)).unwrap()
    };
    let between = |text: &str, start: &str, end: &str| {
        let from = text.find(start).unwrap() + start.len();
        text[from..from + text[from..].find(end).unwrap()].to_owned()
    };
    let is_word =
        |word: &str| !word.is_empty() && word.bytes().all(|b| b.is_ascii_lowercase() || b == b'_');

    let errors = between(&read("errors.ts"), "errorTexts = {", "} as const");
    let codes: Vec<_> = errors
        .lines()
        .filter_map(|line| line.strip_prefix("  ")?.split(':').next())
        .filter(|word| is_word(word))
        .map(str::to_owned)
        .collect();
    assert!(codes.len() >= 30, "{codes:?}");
    for code in &codes {
        assert!(
            serde_json::from_value::<ErrorCode>(json!(code)).is_ok(),
            "{code}"
        );
    }

    let states = read("states.ts");
    let quoted = |name: &str| -> Vec<Value> {
        let block = between(&states, &format!("{name} = ["), "] as const");
        let words = block
            .lines()
            .filter_map(|line| line.trim().strip_prefix('"'));
        words
            .filter_map(|line| line.split('"').next())
            .map(|word| json!(word))
            .collect()
    };
    let states = quoted("profileStates");
    assert_eq!(states.len(), 8);
    for state in states {
        assert!(
            serde_json::from_value::<ProfileState>(state.clone()).is_ok(),
            "{state}"
        );
    }
}

/// The temporary folder of macOS is so long that the path of a socket in it does not fit.
fn short_home() -> tempfile::TempDir {
    if cfg!(unix) {
        tempfile::tempdir_in("/tmp").unwrap()
    } else {
        tempfile::tempdir().unwrap()
    }
}

/// Windows has no queue: a place for the next program exists only after the last one was accepted.
#[tokio::test]
async fn takes_the_next_program_after_one_that_left_at_once() {
    use interprocess::local_socket::{
        GenericFilePath, ToFsName, tokio::Stream, traits::tokio::Stream as _,
    };
    use std::time::Duration;
    use tokio::time::{sleep, timeout};
    let home = short_home();
    let endpoint = Endpoint::new(home.path(), &Name::random());
    let listener = endpoint.bind().unwrap();
    tokio::spawn(async move {
        loop {
            drop(listener.accept().await);
        }
    });
    for _ in 0..50 {
        let connected = timeout(Duration::from_secs(5), async {
            loop {
                let name = endpoint.address().to_fs_name::<GenericFilePath>().unwrap();
                match Stream::connect(name).await {
                    Ok(stream) => return stream,
                    // All places are taken for a moment.
                    Err(_) => sleep(Duration::from_millis(5)).await,
                }
            }
        });
        drop(connected.await.expect("the next program is not accepted"));
    }
}

#[tokio::test]
async fn one_wallet_for_one_installation() {
    let home = short_home();
    let endpoint = Endpoint::new(home.path(), &Name::random());
    let _listener = endpoint.bind().unwrap();
    assert!(matches!(endpoint.bind(), Err(BindError::AlreadyRunning)));
}

#[cfg(unix)]
mod unix {
    use super::*;
    use std::os::unix::fs::{PermissionsExt, symlink};

    #[tokio::test]
    async fn starts_after_a_crash() {
        let home = short_home();
        let endpoint = Endpoint::new(home.path(), &Name::random());
        let run = home.path().join(".youknow/run");
        std::fs::create_dir_all(&run).unwrap();
        for folder in [home.path().join(".youknow"), run] {
            std::fs::set_permissions(folder, PermissionsExt::from_mode(0o700)).unwrap();
        }
        // The standard library leaves the file behind, as a killed process does.
        drop(std::os::unix::net::UnixListener::bind(endpoint.address()).unwrap());
        assert!(endpoint.address().exists());
        assert!(endpoint.bind().is_ok());
    }

    #[tokio::test]
    async fn refuses_a_folder_that_others_can_reach() {
        let home = short_home();
        let endpoint = Endpoint::new(home.path(), &Name::random());
        drop(endpoint.bind().unwrap());
        let run = home.path().join(".youknow/run");
        std::fs::set_permissions(&run, PermissionsExt::from_mode(0o755)).unwrap();
        assert!(matches!(endpoint.bind(), Err(BindError::UnsafeFolder(_))));

        std::fs::set_permissions(&run, PermissionsExt::from_mode(0o700)).unwrap();
        std::fs::rename(&run, home.path().join("elsewhere")).unwrap();
        symlink(home.path().join("elsewhere"), &run).unwrap();
        assert!(matches!(endpoint.bind(), Err(BindError::UnsafeFolder(_))));
    }
}
