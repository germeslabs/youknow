//! One app for each user of a Mac. The single instance plugin has one file in `/tmp` for the whole computer there, so
//! another user could end our start, or see that we run. Windows and Linux keep the users apart by themselves.

use std::{io::Read, os::unix::net::UnixStream, path::Path, time::Duration};
use youknow_wallet_ipc::{BindError, Endpoint, Listener, Name};

/// The app that runs answers at once. One that hangs must not keep the second start for ever.
const PATIENCE: Duration = Duration::from_secs(5);

/// The later starts of this user, for the app that was first.
pub struct LaterStarts(Listener);

impl LaterStarts {
    /// `None` when the app already runs. It has been asked to show its window then. Has to be called inside a Tokio
    /// runtime.
    pub fn listen(home: &Path) -> Result<Option<Self>, BindError> {
        let name = Name::try_from("window".to_owned()).expect("the name is valid");
        // In the private folder of the user, next to the socket for the agents.
        let endpoint = Endpoint::new(home, &name);
        match endpoint.bind() {
            Ok(listener) => Ok(Some(Self(listener))),
            Err(BindError::AlreadyRunning) => {
                // It hangs up after it has shown the window. If it does not answer, there is nothing else to try.
                if let Ok(mut first) = UnixStream::connect(endpoint.address()) {
                    let _ = first.set_read_timeout(Some(PATIENCE));
                    let _ = first.read(&mut [0]);
                }
                Ok(None)
            }
            Err(error) => Err(error),
        }
    }

    pub async fn each(self, mut show: impl FnMut()) {
        loop {
            let later = self.0.accept().await;
            show();
            drop(later);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;
    use tokio::{sync::mpsc, task::spawn_blocking};

    /// The temporary folder of macOS is too long for the path of a socket.
    fn home() -> tempfile::TempDir {
        tempfile::tempdir_in("/tmp").unwrap()
    }

    #[tokio::test]
    async fn a_second_start_asks_the_first_one_to_show_its_window() {
        let home = home();
        let first = LaterStarts::listen(home.path()).unwrap().unwrap();
        let (shown, mut asked) = mpsc::unbounded_channel();
        let first = tokio::spawn(first.each(move || shown.send(()).unwrap()));

        let path = home.path().to_owned();
        let runtime = tokio::runtime::Handle::current();
        let started = Instant::now();
        let second = spawn_blocking(move || {
            let _inside = runtime.enter();
            LaterStarts::listen(&path).unwrap().is_none()
        });
        assert!(second.await.unwrap());
        assert!(started.elapsed() < PATIENCE);
        asked.try_recv().unwrap();

        // The file outlives a crash, and the next start takes its place.
        first.abort();
        let _ = first.await;
        assert!(LaterStarts::listen(home.path()).unwrap().is_some());
    }

    #[tokio::test]
    async fn another_user_has_an_app_of_their_own() {
        let (ann, ben) = (home(), home());
        let _first = LaterStarts::listen(ann.path()).unwrap().unwrap();
        assert!(LaterStarts::listen(ben.path()).unwrap().is_some());
    }
}
