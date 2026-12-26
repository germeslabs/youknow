//! `wallet/tests/vectors/approvals.json`, then what vectors cannot say: time, withdrawal and races.

use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc, Barrier,
        atomic::{AtomicU64, Ordering},
    },
    thread,
};
use youknow_wallet_approval::{
    Amount, Gate, NoOwnerCheck, OwnerCheck, OwnerQuestion, OwnerRefusal, Prompt, Refusal, Request,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Vectors {
    now: u64,
    requests: HashMap<String, Value>,
    shown: HashMap<String, Value>,
    calls: HashMap<String, Value>,
    amounts: Vec<AmountCase>,
    refused_to_ask: Vec<Case>,
    changed_after_approval: Vec<Case>,
}
#[derive(Deserialize)]
struct AmountCase {
    units: String,
    text: String,
}
#[derive(Deserialize)]
struct Case {
    name: String,
    request: String,
    set: Map<String, Value>,
    code: Option<String>,
}

fn vectors() -> Vectors {
    serde_json::from_str(include_str!("../../../../tests/vectors/approvals.json")).unwrap()
}

fn changed(base: &Value, set: &Map<String, Value>) -> Value {
    let mut request = base.clone();
    for (path, value) in set {
        let (parent, name) = path.rsplit_once('/').unwrap();
        request.pointer_mut(parent).unwrap()[name] = value.clone();
    }
    request
}

fn parse(request: &Value) -> Result<Request, Refusal> {
    // As text, like on the channel.
    serde_json::from_str(&request.to_string()).map_err(|_| Refusal::InvalidRequest)
}

fn request(kind: &str) -> Request {
    parse(&vectors().requests[kind]).unwrap()
}

struct Present;
impl OwnerCheck for Present {
    fn verify(&self, _: &OwnerQuestion) -> Result<(), OwnerRefusal> {
        Ok(())
    }
}

/// Something happens while the system waits for the owner, who agrees in the end.
struct Meanwhile<F: Fn()>(F);
impl<F: Fn() + Send + Sync> OwnerCheck for Meanwhile<F> {
    fn verify(&self, _: &OwnerQuestion) -> Result<(), OwnerRefusal> {
        (self.0)();
        Ok(())
    }
}

struct Clock(Arc<AtomicU64>);
impl Clock {
    fn set(&self, time: u64) {
        self.0.store(time, Ordering::SeqCst);
    }
}

fn gate() -> (Gate, Clock) {
    let time = Arc::new(AtomicU64::new(vectors().now));
    let clock = Clock(time.clone());
    (Gate::new(move || time.load(Ordering::SeqCst)), clock)
}

fn ask(gate: &Gate, request: &Request) -> Prompt {
    gate.ask(request.clone()).unwrap()
}

type Withdraw = fn(&Gate);
const WITHDRAWALS: [(&str, Withdraw); 4] = [
    ("cancel", |gate| gate.cancel(&request("pay").request_id)),
    ("disconnect", |gate| gate.disconnect("connection-1")),
    ("profile", |gate| gate.invalidate_profile("buyer")),
    ("lock", Gate::invalidate_all),
];

#[test]
fn shows_and_signs_what_the_vectors_say() {
    let vectors = vectors();
    for (kind, value) in &vectors.requests {
        let (gate, _) = gate();
        let request = parse(value).unwrap();
        let prompt = ask(&gate, &request);
        assert_eq!(json!(prompt.summary()), vectors.shown[kind]);
        prompt.approve(&Present).unwrap();
        let permit = gate.take(&request).unwrap();
        let call = json!({ "tool": permit.call().tool, "arguments": permit.call().arguments });
        assert_eq!(call, vectors.calls[kind]);
    }
}

#[test]
fn writes_amounts_without_rounding() {
    for case in vectors().amounts {
        assert_eq!(Amount::try_from(case.units).unwrap().as_usdc(), case.text);
    }
}

#[test]
fn refuses_to_ask_about_what_it_cannot_show() {
    let vectors = vectors();
    for case in &vectors.refused_to_ask {
        let (gate, _) = gate();
        let refusal = parse(&changed(&vectors.requests[&case.request], &case.set))
            .and_then(|request| gate.ask(request))
            .err()
            .map(Refusal::code);
        assert_eq!(refusal, case.code.as_deref(), "{}", case.name);
    }
}

#[test]
fn an_approval_is_good_only_for_the_same_request_and_is_used_up_by_a_wrong_one() {
    let vectors = vectors();
    for case in &vectors.changed_after_approval {
        let (gate, _) = gate();
        let base = &vectors.requests[&case.request];
        let approved = parse(base).unwrap();
        ask(&gate, &approved).approve(&Present).unwrap();
        let again = parse(&changed(base, &case.set)).unwrap();
        let refusal = gate.take(&again).err().map(Refusal::code);
        assert_eq!(refusal, case.code.as_deref(), "{}", case.name);
        if again.request_id == approved.request_id {
            assert_eq!(gate.take(&approved).err(), Some(Refusal::Cancelled));
        }
    }
}

/// Every single value, so that a field added later cannot be forgotten.
#[test]
fn no_field_can_change_after_the_approval() {
    fn paths(value: &Value, path: String, found: &mut Vec<String>) {
        match value {
            Value::Object(fields) => fields
                .iter()
                .for_each(|(name, value)| paths(value, format!("{path}/{name}"), found)),
            _ => found.push(path),
        }
    }
    let other = |value: &Value| match value {
        Value::Number(number) => json!(number.as_u64().unwrap() + 1),
        Value::String(text) if text == "codex" => json!("claude-code"),
        Value::String(text) if text == "claude-code" => json!("codex"),
        Value::String(text) => {
            let (rest, last) = text.split_at(text.len() - 1);
            json!(format!("{rest}{}", if last == "1" { "2" } else { "1" }))
        }
        _ => panic!("a new kind of value"),
    };
    for base in vectors().requests.values() {
        let mut found = Vec::new();
        paths(base, String::new(), &mut found);
        for path in found.iter().filter(|path| *path != "/action/kind") {
            let (gate, _) = gate();
            ask(&gate, &parse(base).unwrap()).approve(&Present).unwrap();
            let mut again = base.clone();
            let value = again.pointer_mut(path).unwrap();
            *value = other(value);
            let again = parse(&again).unwrap_or_else(|_| panic!("{path} is still well formed"));
            assert!(gate.take(&again).is_err(), "{path}");
        }
    }
}

#[test]
fn the_system_asks_about_the_same_request() {
    struct Asks(&'static str);
    impl OwnerCheck for Asks {
        fn verify(&self, question: &OwnerQuestion) -> Result<(), OwnerRefusal> {
            assert_eq!(question.text, self.0);
            assert_eq!(question.generation, 1);
            Err(OwnerRefusal::Locked)
        }
    }
    for (kind, text) in [
        ("pay", "pay 0.05 USDC for forecast 7"),
        ("open", "show forecast 7 to Claude Code"),
    ] {
        let refusal = ask(&gate().0, &request(kind)).approve(&Asks(text));
        assert_eq!(refusal, Err(Refusal::WalletLocked));
    }
}

#[test]
fn nothing_can_be_approved_without_a_proven_check_of_the_owner() {
    let (gate, _) = gate();
    let request = request("pay");
    let refusal = ask(&gate, &request).approve(&NoOwnerCheck).err();
    assert_eq!(refusal, Some(Refusal::IsolationUnverified));
    assert_eq!(gate.take(&request).err(), Some(Refusal::Cancelled));
}

#[test]
fn only_an_answered_question_gives_a_permit() {
    let (gate, _) = gate();
    let request = request("pay");
    let prompt = ask(&gate, &request);
    assert_eq!(gate.take(&request).err(), Some(Refusal::Cancelled));
    // The early attempt has not hurt the question, and its id cannot be asked about twice.
    let second = gate.ask(request.clone()).err();
    assert_eq!(second, Some(Refusal::InvalidRequest));
    assert_eq!(prompt.decline(), Refusal::ConsentDeclined);
    assert_eq!(gate.take(&request).err(), Some(Refusal::Cancelled));

    // Closing the window is no approval.
    drop(ask(&gate, &request));
    assert_eq!(gate.take(&request).err(), Some(Refusal::Cancelled));
}

#[test]
fn the_deadline_counts_at_every_step() {
    let request = request("pay");
    let last = request.deadline;

    let (gate, clock) = gate();
    let prompt = ask(&gate, &request);
    clock.set(last);
    prompt.approve(&Present).unwrap();
    let permit = gate.take(&request).unwrap();
    assert_eq!(permit.release("signature"), Ok("signature"));

    clock.set(last - 1);
    let prompt = ask(&gate, &request);
    clock.set(last + 1);
    assert_eq!(prompt.approve(&Present), Err(Refusal::ConsentExpired));

    clock.set(last);
    let slow_owner = Meanwhile(|| clock.set(last + 1));
    let refusal = ask(&gate, &request).approve(&slow_owner);
    assert_eq!(refusal, Err(Refusal::ConsentExpired));

    clock.set(last);
    ask(&gate, &request).approve(&Present).unwrap();
    clock.set(last + 1);
    assert_eq!(gate.take(&request).err(), Some(Refusal::ConsentExpired));

    clock.set(last);
    ask(&gate, &request).approve(&Present).unwrap();
    let permit = gate.take(&request).unwrap();
    clock.set(last + 1);
    assert_eq!(permit.release("signature"), Err(Refusal::ConsentExpired));
}

#[test]
fn an_approval_lasts_at_most_five_minutes() {
    let (gate, clock) = gate();
    let now = vectors().now;
    let mut request = parse(&changed(
        &vectors().requests["pay"],
        json!({ "/action/authorization/validBefore": "1900000000" })
            .as_object()
            .unwrap(),
    ))
    .unwrap();
    request.deadline = 1_899_999_999;
    let prompt = ask(&gate, &request);
    assert_eq!(prompt.summary().deadline, now + 300);
    prompt.approve(&Present).unwrap();
    clock.set(now + 301);
    assert_eq!(gate.take(&request).err(), Some(Refusal::ConsentExpired));
}

#[test]
fn a_withdrawn_request_gives_no_signature_at_any_step() {
    let request = request("pay");
    for (name, withdraw) in WITHDRAWALS {
        let (gate, _) = gate();
        let prompt = ask(&gate, &request);
        withdraw(&gate);
        assert!(prompt.cancelled().is_cancelled(), "{name}");
        assert_eq!(prompt.approve(&Present), Err(Refusal::Cancelled), "{name}");

        let while_waiting = Meanwhile(|| withdraw(&gate));
        let refusal = ask(&gate, &request).approve(&while_waiting);
        assert_eq!(refusal, Err(Refusal::Cancelled), "{name}");

        ask(&gate, &request).approve(&Present).unwrap();
        withdraw(&gate);
        assert_eq!(gate.take(&request).err(), Some(Refusal::Cancelled));

        // During the call: the token stops the child process, and a late signature is dropped.
        ask(&gate, &request).approve(&Present).unwrap();
        let permit = gate.take(&request).unwrap();
        withdraw(&gate);
        assert!(permit.cancelled().is_cancelled(), "{name}");
        assert_eq!(permit.release("late"), Err(Refusal::Cancelled), "{name}");
    }
}

#[test]
fn a_withdrawal_leaves_the_requests_of_others() {
    let (gate, _) = gate();
    let mut other = request("open");
    other.caller.connection_id = "connection-2".into();
    other.caller.profile.profile_id = "other".into();
    ask(&gate, &other).approve(&Present).unwrap();
    for (_, withdraw) in &WITHDRAWALS[..3] {
        withdraw(&gate);
    }
    assert!(gate.take(&other).is_ok());
}

/// The handle of a withdrawn request must not touch a new one with the same id.
#[test]
fn an_old_window_has_no_power_over_a_new_request() {
    let (gate, _) = gate();
    let request = request("pay");
    let old = ask(&gate, &request);
    gate.cancel(&request.request_id);
    let new = ask(&gate, &request);
    assert_eq!(old.approve(&Present), Err(Refusal::Cancelled));
    assert_eq!(gate.take(&request).err(), Some(Refusal::Cancelled));
    new.approve(&Present).unwrap();
    assert!(gate.take(&request).is_ok());
}

#[test]
fn the_child_process_gets_one_call_and_only_the_approved_one() {
    let vectors = vectors();
    let (gate, _) = gate();
    let request = request("pay");
    ask(&gate, &request).approve(&Present).unwrap();
    let mut permit = gate.take(&request).unwrap();
    let call = permit.call().clone();

    let mut other = call.arguments.clone();
    other["message"]["value"] = json!("50001");
    let opening = &vectors.calls["open"];
    for (tool, arguments) in [
        (call.tool, &other),
        ("cdp_evm_accounts_sign_message", &opening["arguments"]),
        ("cdp_evm_accounts_sign_hash", &call.arguments),
    ] {
        assert_eq!(permit.claim(tool, arguments), Err(Refusal::Cancelled));
    }
    assert_eq!(permit.claim(call.tool, &call.arguments), Ok(()));
    let repeated = permit.claim(call.tool, &call.arguments);
    assert_eq!(repeated, Err(Refusal::Cancelled));
}

#[test]
fn many_attempts_at_once_get_one_permit() {
    const THREADS: usize = 8;
    let request = request("pay");
    for _ in 0..200 {
        let (gate, _) = gate();
        ask(&gate, &request).approve(&Present).unwrap();
        let start = Barrier::new(THREADS);
        let permits = thread::scope(|scope| {
            let attempts: Vec<_> = (0..THREADS)
                .map(|_| {
                    scope.spawn(|| {
                        start.wait();
                        gate.take(&request).ok()
                    })
                })
                .collect();
            // Collected first, so that no permit ends while others still try.
            let permits: Vec<_> = attempts.into_iter().map(|a| a.join().unwrap()).collect();
            permits.into_iter().flatten().count()
        });
        assert_eq!(permits, 1);
    }
}

/// Either order is right, but once `invalidate_all` has returned, no signature may come out.
#[test]
fn a_lock_during_the_call_wins() {
    let request = request("pay");
    for _ in 0..200 {
        let (gate, _) = gate();
        ask(&gate, &request).approve(&Present).unwrap();
        let start = Barrier::new(2);
        thread::scope(|scope| {
            let signing = scope.spawn(|| {
                start.wait();
                gate.take(&request)
            });
            start.wait();
            gate.invalidate_all();
            if let Ok(permit) = signing.join().unwrap() {
                assert_eq!(permit.release("late"), Err(Refusal::Cancelled));
            }
        });
    }
}

#[test]
fn only_so_many_requests_wait_for_the_owner() {
    let (gate, _) = gate();
    let numbered = |number: usize, agent: usize| {
        let mut one = request("pay");
        one.request_id = format!("{number:032x}").try_into().unwrap();
        one.caller.connection_id = format!("connection-{agent}");
        one
    };
    let mut prompts: Vec<_> = (0..4).map(|n| ask(&gate, &numbered(n, 0))).collect();
    let refusal = |request| gate.ask(request).err();
    assert_eq!(refusal(numbered(4, 0)), Some(Refusal::RateLimited));

    // Another agent still gets its places, until all of them are taken.
    prompts.extend((4..16).map(|n| ask(&gate, &numbered(n, n / 4))));
    assert_eq!(refusal(numbered(16, 4)), Some(Refusal::RateLimited));

    // Every answer and every withdrawal frees a place. An approved request does not wait for the owner any more.
    prompts.remove(0).decline();
    prompts.push(ask(&gate, &numbered(16, 0)));
    prompts.remove(0).approve(&Present).unwrap();
    prompts.push(ask(&gate, &numbered(17, 0)));
    assert_eq!(refusal(numbered(18, 0)), Some(Refusal::RateLimited));
    gate.disconnect("connection-0");
    prompts.push(ask(&gate, &numbered(18, 0)));
}
