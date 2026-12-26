//! What reaches the page: the views of the wallet service, and the request that this process holds.

use serde_json::{Map, Value};
use std::sync::{Arc, Mutex};
use youknow_wallet_desktop::{Screen, View, Window};
use youknow_wallet_host::{Window as _, WindowView};
use youknow_wallet_ipc::ErrorCode;

#[derive(Default)]
struct Seen {
    shown: u32,
    views: Vec<Option<View>>,
}
#[derive(Clone, Default)]
struct Glass(Arc<Mutex<Seen>>);
impl Window for Glass {
    fn show(&self) {
        self.0.lock().unwrap().shown += 1;
    }
    fn update(&self, view: Option<&View>) {
        self.0.lock().unwrap().views.push(view.cloned());
    }
}

fn fixtures() -> Map<String, Value> {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/views.json");
    serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
}
fn fixture(name: &str) -> Map<String, Value> {
    fixtures()[name].as_object().unwrap().clone()
}

#[test]
fn both_sides_know_the_same_views() {
    for (name, view) in fixtures() {
        let read: View = serde_json::from_value(view.clone()).unwrap();
        assert_eq!(serde_json::to_value(read).unwrap(), view, "{name}");
    }
}

#[test]
fn only_this_process_can_announce_a_request() {
    let glass = Glass::default();
    let screen = Screen::new(Box::new(glass.clone()));
    assert_eq!(screen.view(), None);
    // The service names a request. It is not shown: this process has none.
    screen.publish(fixture("consent-pay")).unwrap();
    assert_eq!(screen.view().unwrap().request, None);

    let request: View = serde_json::from_value(fixture("consent-pay").into()).unwrap();
    screen.announce(request.request.clone());
    assert_eq!(screen.view().unwrap().request, request.request);
    // It stays with the next view, and goes when the service ends.
    screen.publish(fixture("ready")).unwrap();
    assert_eq!(screen.view().unwrap().request, request.request);
    screen.service_lost();
    assert_eq!(screen.view(), None);
    screen.publish(fixture("ready")).unwrap();
    assert_eq!(screen.view().unwrap().request, None);

    let seen = glass.0.lock().unwrap();
    assert_eq!(seen.views.len(), 5);
    assert_eq!(seen.views[3], None);
    assert_eq!(seen.shown, 0);
}

#[test]
fn a_view_with_anything_else_is_refused() {
    let screen = Screen::new(Box::new(Glass::default()));
    screen.publish(fixture("ready")).unwrap();
    let before = screen.view();
    let mut view = fixture("unconfigured");
    view.insert("keyId".into(), "MARKER-KEY-ID".into());
    assert_eq!(screen.publish(view), Err(ErrorCode::InvalidRequest));
    assert_eq!(screen.view(), before);
    screen.show(WindowView::Setup);
}
