use crate::view::{PendingRequest, View};
use serde_json::{Map, Value};
use std::sync::{Mutex, MutexGuard, PoisonError};
use youknow_wallet_host::WindowView;
use youknow_wallet_ipc::ErrorCode;

/// The window, as far as the state on it needs it.
pub trait Window: Send + Sync + 'static {
    /// Shows the one window and brings it to the front.
    fn show(&self);
    /// `None` while the wallet service is not running.
    fn update(&self, view: Option<&View>);
}

/// What the page shows: the state from the wallet service, together with the request that waits in this process.
pub struct Screen {
    shown: Mutex<Shown>,
    window: Box<dyn Window>,
}
#[derive(Default)]
struct Shown {
    view: Option<View>,
    request: Option<PendingRequest>,
}

impl Screen {
    pub fn new(window: Box<dyn Window>) -> Self {
        Self {
            shown: Mutex::default(),
            window,
        }
    }

    pub fn view(&self) -> Option<View> {
        lock(&self.shown).view()
    }

    /// Announces a request to the owner, or takes it back. The page only shows it: it is decided in a prompt of the system.
    pub fn announce(&self, request: Option<PendingRequest>) {
        self.change(|shown| shown.request = request);
    }

    /// The lock is held until the window has the news, so that two changes cannot arrive in the wrong order.
    fn change(&self, edit: impl FnOnce(&mut Shown)) {
        let mut shown = lock(&self.shown);
        edit(&mut shown);
        self.window.update(shown.view().as_ref());
    }
}

impl Shown {
    fn view(&self) -> Option<View> {
        let mut view = self.view.clone()?;
        view.request.clone_from(&self.request);
        Some(view)
    }
}

impl youknow_wallet_host::Window for Screen {
    fn publish(&self, view: Map<String, Value>) -> Result<(), ErrorCode> {
        let view = serde_json::from_value(Value::Object(view));
        let view: View = view.map_err(|_| ErrorCode::InvalidRequest)?;
        self.change(|shown| shown.view = Some(view));
        Ok(())
    }
    fn show(&self, _: WindowView) {
        self.window.show();
    }
    fn service_lost(&self) {
        self.change(|shown| *shown = Shown::default());
    }
}

fn lock(shown: &Mutex<Shown>) -> MutexGuard<'_, Shown> {
    shown.lock().unwrap_or_else(PoisonError::into_inner)
}
