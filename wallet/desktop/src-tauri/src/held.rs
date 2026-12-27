use serde_json::Value;
use youknow_wallet_host::{
    Cdp, CdpId, CdpPurpose, CredentialState, Credentials, ProfileKey, Reply,
};
use youknow_wallet_ipc::{Address, ErrorCode, Name};

/// A part that takes and uses no credential, because this system has not proven that only the app can reach one. What an
/// earlier version has stored can still be seen and deleted.
pub struct Held<T>(pub T);

fn refuse<'a, T: Send + 'a>() -> Reply<'a, T> {
    Box::pin(async { Err(ErrorCode::IsolationUnverified) })
}

impl Credentials for Held<Box<dyn Credentials>> {
    fn state<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, CredentialState> {
        self.0.state(profile_id)
    }
    /// Before the file picker opens.
    fn import<'a>(&'a self, _: &'a Name) -> Reply<'a, ProfileKey> {
        refuse()
    }
    fn commit<'a>(&'a self, _: &'a ProfileKey, _: &'a Address) -> Reply<'a, ()> {
        refuse()
    }
    fn erase<'a>(&'a self, profile: &'a ProfileKey) -> Reply<'a, ()> {
        self.0.erase(profile)
    }
}

/// Also for reads: the CLI gets the API key for them.
impl Cdp for Held<Box<dyn Cdp>> {
    fn open(&self, _: CdpPurpose) -> Reply<'_, CdpId> {
        refuse()
    }
    fn exchange<'a>(&'a self, id: &'a CdpId, message: Value) -> Reply<'a, Option<Value>> {
        self.0.exchange(id, message)
    }
    fn close(&self, id: &CdpId) {
        self.0.close(id);
    }
    fn close_all(&self) {
        self.0.close_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json};
    use std::sync::{Arc, Mutex};

    /// Writes down what reaches the real part.
    #[derive(Clone, Default)]
    struct Real(Arc<Mutex<Vec<&'static str>>>);
    impl Real {
        fn note<'a, T: Send + 'a>(&self, what: &'static str, answer: T) -> Reply<'a, T> {
            self.0.lock().unwrap().push(what);
            Box::pin(async { Ok(answer) })
        }
    }
    fn key() -> ProfileKey {
        from_value(json!({ "installationId": "install-1", "profileId": "buyer", "generation": 1 }))
            .unwrap()
    }
    impl Credentials for Real {
        fn state<'a>(&'a self, _: &'a Name) -> Reply<'a, CredentialState> {
            self.note("state", CredentialState::default())
        }
        fn import<'a>(&'a self, _: &'a Name) -> Reply<'a, ProfileKey> {
            self.note("import", key())
        }
        fn commit<'a>(&'a self, _: &'a ProfileKey, _: &'a Address) -> Reply<'a, ()> {
            self.note("commit", ())
        }
        fn erase<'a>(&'a self, _: &'a ProfileKey) -> Reply<'a, ()> {
            self.note("erase", ())
        }
    }
    impl Cdp for Real {
        fn open(&self, _: CdpPurpose) -> Reply<'_, CdpId> {
            self.0.lock().unwrap().push("open");
            Box::pin(async { Err(ErrorCode::Internal) })
        }
        fn exchange<'a>(&'a self, _: &'a CdpId, _: Value) -> Reply<'a, Option<Value>> {
            self.note("exchange", None)
        }
        fn close(&self, _: &CdpId) {}
        fn close_all(&self) {}
    }

    #[test]
    fn no_credential_comes_in_and_what_is_there_can_be_deleted() {
        let real = Real::default();
        let held = Held(Box::new(real.clone()) as Box<dyn Credentials>);
        tauri::async_runtime::block_on(async {
            let profile_id = key().profile_id;
            let address = from_value(json!(format!("0x{}", "b1".repeat(20)))).unwrap();
            let refused = ErrorCode::IsolationUnverified;
            assert_eq!(held.import(&profile_id).await, Err(refused));
            assert_eq!(held.commit(&key(), &address).await, Err(refused));
            assert_eq!(
                held.state(&profile_id).await,
                Ok(CredentialState::default())
            );
            assert_eq!(held.erase(&key()).await, Ok(()));
        });
        assert_eq!(*real.0.lock().unwrap(), ["state", "erase"]);
    }

    #[test]
    fn the_coinbase_cli_starts_for_nothing() {
        let real = Real::default();
        let held = Held(Box::new(real.clone()) as Box<dyn Cdp>);
        let purposes = [
            json!({ "purpose": "read_account", "profile": key() }),
            json!({ "purpose": "sign", "request": {} }),
        ];
        for purpose in purposes {
            let opened = tauri::async_runtime::block_on(held.open(from_value(purpose).unwrap()));
            assert_eq!(opened, Err(ErrorCode::IsolationUnverified));
        }
        assert!(real.0.lock().unwrap().is_empty());
    }

    /// The parts of `Parts::absent` refuse with another code.
    #[test]
    #[cfg(not(feature = "markers"))]
    fn the_app_for_users_holds_both_parts() {
        struct NoWindow;
        impl crate::Window for NoWindow {
            fn show(&self) {}
            fn update(&self, _: Option<&crate::View>) {}
        }
        let home = tempfile::tempdir().unwrap();
        let settings = crate::Settings::load(home.path()).unwrap();
        let desk = crate::Desk::new(settings, Box::new(NoWindow), crate::Parts::absent());
        let native = desk.service.native();
        let read = json!({ "purpose": "read_account", "profile": key() });
        tauri::async_runtime::block_on(async {
            let refused = ErrorCode::IsolationUnverified;
            assert_eq!(
                native.credentials.import(&key().profile_id).await,
                Err(refused)
            );
            assert_eq!(
                native.cdp.open(from_value(read).unwrap()).await,
                Err(refused)
            );
        });
    }
}
