use crate::{
    server::{Guard, PeerEvidence, WalletService, serve},
    values::Name,
};
use interprocess::local_socket::{
    GenericFilePath, ListenerOptions, ToFsName,
    tokio::{Listener as SocketListener, Stream},
    traits::{StreamCommon, tokio::Listener as _},
};
use std::{
    io,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::sync::Semaphore;

const MAX_CONNECTIONS: usize = 32;

/// Where the agent finds the service: a Unix socket in a folder of the user, or a named pipe on Windows. Never a port:
/// every program and web page of the computer could reach one. `wallet/src/config/` makes the same address.
#[derive(Debug, Clone)]
pub struct Endpoint {
    address: PathBuf,
}

#[derive(Debug, thiserror::Error)]
pub enum BindError {
    #[error("the wallet is already running")]
    AlreadyRunning,
    #[error("other users of this computer can change {0}")]
    UnsafeFolder(PathBuf),
    #[error("cannot open the channel: {0}")]
    Io(#[from] io::Error),
}

pub struct Listener(SocketListener);

impl Endpoint {
    /// The folder `.youknow` in the home folder is short on purpose: the path of a socket has at most 103 bytes on macOS.
    /// It does not depend on variables such as `XDG_RUNTIME_DIR`, which agent clients do not pass on.
    pub fn new(home: &Path, installation: &Name) -> Self {
        let name = installation.as_str();
        let address = if cfg!(windows) {
            PathBuf::from(format!(r"\\.\pipe\youknow-wallet-{name}"))
        } else {
            home.join(".youknow/run").join(format!("{name}.sock"))
        };
        Self { address }
    }

    pub fn address(&self) -> &Path {
        &self.address
    }

    /// Has to be called inside a Tokio runtime.
    pub fn bind(&self) -> Result<Listener, BindError> {
        self.prepare()?;
        let name = self.address.as_path().to_fs_name::<GenericFilePath>()?;
        let options = restrict(ListenerOptions::new().name(name))?;
        options.create_tokio().map(Listener).map_err(|error| {
            // Windows says "access denied" when a pipe with this name exists.
            let is_taken = error.kind() == io::ErrorKind::AddrInUse
                || (cfg!(windows) && error.kind() == io::ErrorKind::PermissionDenied);
            if is_taken {
                BindError::AlreadyRunning
            } else {
                error.into()
            }
        })
    }

    #[cfg(unix)]
    fn prepare(&self) -> Result<(), BindError> {
        use std::os::unix::net::UnixStream;
        let run = self.address.parent().unwrap_or(Path::new("/"));
        for folder in run.parent().into_iter().chain([run]) {
            private_folder(folder)?;
        }
        // A socket file outlives a crash. Nobody answers there then, and only this user can have made it.
        match UnixStream::connect(&self.address) {
            Ok(_) => Err(BindError::AlreadyRunning),
            Err(error) if error.kind() == io::ErrorKind::ConnectionRefused => {
                Ok(std::fs::remove_file(&self.address)?)
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    #[cfg(windows)]
    fn prepare(&self) -> Result<(), BindError> {
        Ok(())
    }
}

/// Creates the folder, or checks that an existing one belongs to this user alone.
#[cfg(unix)]
fn private_folder(folder: &Path) -> Result<(), BindError> {
    use std::os::unix::fs::{DirBuilderExt, MetadataExt};
    match std::fs::DirBuilder::new().mode(0o700).create(folder) {
        Err(error) if error.kind() != io::ErrorKind::AlreadyExists => return Err(error.into()),
        _ => {}
    }
    // Not `metadata`: a link could lead to a folder of somebody else.
    let found = std::fs::symlink_metadata(folder)?;
    let is_ours = found.is_dir()
        && found.uid() == rustix::process::geteuid().as_raw()
        && found.mode() & 0o077 == 0;
    if is_ours {
        Ok(())
    } else {
        Err(BindError::UnsafeFolder(folder.to_owned()))
    }
}

/// The folder already keeps other users out.
#[cfg(unix)]
fn restrict(options: ListenerOptions<'_>) -> io::Result<ListenerOptions<'_>> {
    Ok(options)
}

/// Only the owner of the pipe may open it: by default everybody can read. Interprocess refuses other computers and a
/// name that is already in use.
#[cfg(windows)]
fn restrict(options: ListenerOptions<'_>) -> io::Result<ListenerOptions<'_>> {
    use interprocess::os::windows::{
        local_socket::ListenerOptionsExt, security_descriptor::SecurityDescriptor,
    };
    let only_owner = SecurityDescriptor::deserialize(widestring::u16cstr!("D:P(A;;GA;;;OW)"))?;
    Ok(options.security_descriptor(only_owner))
}

/// Serves connections until the future is dropped.
pub async fn run<S, G>(listener: Listener, guard: Arc<G>, service: Arc<S>)
where
    S: WalletService,
    G: Guard<Caller = S::Caller>,
{
    let places = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    loop {
        let Ok(stream) = listener.0.accept().await else {
            // For example, too many open files. Do not spin.
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        let (Ok(place), Some(peer)) = (Arc::clone(&places).try_acquire_owned(), evidence(&stream))
        else {
            continue;
        };
        let (guard, service) = (Arc::clone(&guard), Arc::clone(&service));
        tokio::spawn(async move {
            let stream = Arc::new(stream);
            let outgoing = Shared(Arc::clone(&stream));
            serve(&*stream, outgoing, peer, &*guard, service).await;
            drop(place);
        });
    }
}

/// `None` for another user of this computer, also when the system does not say who it is.
fn evidence(stream: &Stream) -> Option<PeerEvidence> {
    let creds = stream.peer_creds().ok()?;
    #[cfg(unix)]
    if creds.euid() != Some(rustix::process::geteuid().as_raw()) {
        return None;
    }
    #[cfg_attr(windows, expect(clippy::useless_conversion))]
    let process_id = creds.pid().and_then(|id| u32::try_from(id).ok());
    // The other systems need calls of their own: W06 and W07.
    let executable = process_id
        .filter(|_| cfg!(target_os = "linux"))
        .and_then(|id| std::fs::read_link(format!("/proc/{id}/exe")).ok());
    Some(PeerEvidence {
        process_id,
        executable,
    })
}

/// The sending end, for tasks that outlive the reading loop.
struct Shared(Arc<Stream>);
impl tokio::io::AsyncWrite for Shared {
    fn poll_write(
        self: std::pin::Pin<&mut Self>,
        context: &mut std::task::Context<'_>,
        bytes: &[u8],
    ) -> std::task::Poll<io::Result<usize>> {
        std::pin::Pin::new(&mut &*self.0).poll_write(context, bytes)
    }
    fn poll_flush(
        self: std::pin::Pin<&mut Self>,
        context: &mut std::task::Context<'_>,
    ) -> std::task::Poll<io::Result<()>> {
        std::pin::Pin::new(&mut &*self.0).poll_flush(context)
    }
    fn poll_shutdown(
        self: std::pin::Pin<&mut Self>,
        context: &mut std::task::Context<'_>,
    ) -> std::task::Poll<io::Result<()>> {
        std::pin::Pin::new(&mut &*self.0).poll_shutdown(context)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `wallet/tests/config/launch.test.ts` expects the same.
    #[test]
    fn listens_where_the_agent_looks() {
        let id = "0123456789abcdef".repeat(2);
        let name = Name::try_from(id.clone()).unwrap();
        let expected = if cfg!(windows) {
            format!(r"\\.\pipe\youknow-wallet-{id}")
        } else {
            format!("/home/ann/.youknow/run/{id}.sock")
        };
        assert_eq!(
            Endpoint::new(Path::new("/home/ann"), &name).address(),
            Path::new(&expected)
        );
    }
}
