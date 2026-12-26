//! Reads a file that the owner selected in the native file window. Nothing here writes, moves or deletes.

use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

use thiserror::Error;
use zeroize::Zeroizing;

use crate::Secret;

/// A real key file has a few hundred bytes.
pub const MAX_FILE_BYTES: usize = 8 * 1024;

/// Has no path and no text of the operating system, because that text often repeats the path.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum SourceError {
    #[error("the file cannot be read")]
    Unreadable,
    #[error("this is not a regular file")]
    NotAFile,
    #[error("the file is too large for a key file")]
    TooLarge,
}

/// Call it only with a path that came from the native file window, never from the web view or from an agent.
pub fn read_selected_file(path: &Path) -> Result<Secret, SourceError> {
    // Before opening: opening a named pipe would wait for its other end.
    check(&fs::metadata(path).map_err(|_| SourceError::Unreadable)?)?;
    let file = File::open(path).map_err(|_| SourceError::Unreadable)?;
    check(&file.metadata().map_err(|_| SourceError::Unreadable)?)?;

    // One spare byte shows that a file grew after the check. The buffer is large enough from the start, because a buffer
    // that grows leaves a copy behind.
    let mut buffer = Zeroizing::new(vec![0; MAX_FILE_BYTES + 1]);
    let mut length = 0;
    let mut file = file;
    while length < buffer.len() {
        match file.read(&mut buffer[length..]) {
            Ok(0) => break,
            Ok(count) => length += count,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return Err(SourceError::Unreadable),
        }
    }
    if length > MAX_FILE_BYTES {
        return Err(SourceError::TooLarge);
    }
    Ok(Secret::new(buffer[..length].to_vec()))
}

fn check(metadata: &fs::Metadata) -> Result<(), SourceError> {
    if !metadata.is_file() {
        Err(SourceError::NotAFile)
    } else if metadata.len() > MAX_FILE_BYTES as u64 {
        Err(SourceError::TooLarge)
    } else {
        Ok(())
    }
}
