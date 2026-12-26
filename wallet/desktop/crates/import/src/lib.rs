//! Takes the credentials of a buyer's Coinbase CDP project from the files that the owner selected, and keeps them in the
//! credential store of the operating system as one complete set.
//!
//! - [`source`] reads a selected file, [`parse`] turns its bytes into [`BuyerSecrets`]. Both treat a file as data only.
//! - [`vault`] stages a set, reads it back, makes it the active one in a single write and removes the old one.
//! - [`native`] does all this for the wallet service: it asks for the files and answers with a generation number.
//! - [`store`] is what an adapter for macOS, Windows or Linux has to provide.
//!
//! No error, `Debug` output or state of this crate contains a credential, a file name or a file path. Only
//! [`Secret::expose`] gives out the bytes.

mod json;
pub mod native;
pub mod parse;
mod secret;
pub mod source;
pub mod store;
pub mod vault;

#[cfg(feature = "testing")]
pub mod testing;

pub use secret::{ApiKeySecret, BuyerSecrets, Secret};

/// The desktop window shows this after an import. The app never changes or deletes the selected files.
pub const ORIGINAL_FILES_WARNING: &str = "The files you selected were not changed or deleted. Copies can remain in \
    Downloads, in backups and in folders that your agent can read. Delete the copies you do not need.";
