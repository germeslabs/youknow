use std::io;

use crate::client::Version;
use crate::entry::Place;

/// Why a client was not changed. The text is safe to show: it never quotes the settings of the client.
#[derive(Debug, thiserror::Error)]
pub enum Problem {
    #[error("the installed server is not usable: {0}")]
    InvalidLaunch(&'static str),
    #[error("version {found} of the client is too old, {minimum} or later is needed")]
    UnsupportedVersion { found: Version, minimum: Version },
    #[error("the settings file of the client cannot be read as valid settings")]
    MalformedSettings,
    /// An entry with our name that this installation did not write, or one that somebody changed since.
    #[error("another server is already registered under the name of YouKnow")]
    NameTaken(Place),
    /// Our own entry, which still starts our program for this profile, but somebody added to it. Only they know why.
    #[error("the entry of YouKnow was changed by hand and has to be removed by hand")]
    Altered(Place),
    /// A second connection to the market would give the agent every tool twice.
    #[error("YouKnow is already connected in another way")]
    AlreadyConnected(Vec<Place>),
    #[error("there is no permission to change the settings of the client")]
    PermissionDenied,
    #[error("the client is writing its settings now")]
    Busy,
    /// The change is not the one that the owner saw. Make a new plan and ask again.
    #[error("the settings changed after the preview")]
    ChangedSincePreview,
    /// The file was written, but the entry was not in it afterwards. The previous settings are back.
    #[error("the change could not be verified, the previous settings were restored")]
    Restored,
    /// Another program wrote the file right after us. Its version stays, because restoring ours would undo its change.
    #[error("another program replaced the settings during the change")]
    Overwritten,
    #[error("the list of registrations cannot be read")]
    DamagedRecords,
    #[error("the settings file cannot be read or written: {0}")]
    Io(io::ErrorKind),
}

impl From<io::Error> for Problem {
    fn from(error: io::Error) -> Self {
        match error.kind() {
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => {
                Self::PermissionDenied
            }
            // The text of the error can contain a path, its kind cannot.
            kind => Self::Io(kind),
        }
    }
}
