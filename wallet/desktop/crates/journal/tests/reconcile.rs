//! The table in `wallet/tests/recovery/reconcile.json`, first as a pure decision, then through the journal.

mod support;

use serde_json::Value;
use support::*;
use youknow_wallet_journal::{
    Address, Authorization, ChainEvidence, Decision, Hash32, Purchase, ReconcileRequest, State,
    decide,
};

fn hash_of(value: &Value) -> Hash32 {
    Hash32::parse(value.as_str().unwrap()).unwrap()
}

fn evidence(request: ReconcileRequest, case: &Value) -> ChainEvidence {
    let offset = case["secondsAfterValidBefore"].as_i64().unwrap();
    let authorization = &case["authorization"];
    let purchase = &case["purchase"];
    ChainEvidence {
        block_time: request.valid_before.checked_add_signed(offset).unwrap(),
        block_is_safe: case["blockIsSafe"].as_bool().unwrap(),
        authorization: match authorization["kind"].as_str().unwrap() {
            "unused" => Authorization::Unused,
            "used_without_event" => Authorization::UsedWithoutEvent,
            "cancelled" => Authorization::Cancelled {
                tx_hash: hash_of(&authorization["txHash"]),
            },
            "transferred" => Authorization::Transferred {
                tx_hash: hash_of(&authorization["txHash"]),
                to: Address::parse(authorization["to"].as_str().unwrap()).unwrap(),
                amount: authorization["amount"].as_str().unwrap().parse().unwrap(),
            },
            other => panic!("{other}"),
        },
        accounted: case["accounted"].as_bool().unwrap(),
        purchase: match purchase["kind"].as_str().unwrap() {
            "not_bought" => Purchase::NotBought,
            "bought_without_event" => Purchase::BoughtWithoutEvent,
            "bought" => Purchase::Bought {
                tx_hash: hash_of(&purchase["txHash"]),
            },
            other => panic!("{other}"),
        },
        returned: (!case["returned"].is_null()).then(|| hash_of(&case["returned"])),
        request,
    }
}

#[test]
fn every_case_has_the_expected_decision_and_state() {
    let vectors: Value =
        serde_json::from_str(include_str!("../../../../tests/recovery/reconcile.json")).unwrap();
    let cases = vectors["cases"].as_array().unwrap();
    assert!(cases.len() >= 19);
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let expected = &case["expected"];
        let folder = tempfile::tempdir().unwrap();
        let mut journal = open(&folder.path().join("journal.sqlite"));
        let id = submitted(&mut journal);
        let request = journal.unresolved(NOW).unwrap().remove(0);
        assert_eq!(
            request.price.to_string(),
            vectors["price"].as_str().unwrap()
        );
        let evidence = evidence(request, &case["evidence"]);

        let (decision, reason, tx_hash, state) = match decide(&evidence) {
            Decision::Verified { tx_hash } => ("verified", None, Some(tx_hash), State::Verified),
            Decision::Conflict { tx_hash, reason } => (
                "conflict",
                Some(reason.as_str()),
                Some(tx_hash),
                State::Conflict,
            ),
            Decision::NotCharged { tx_hash, reason } => (
                "not_charged",
                Some(reason.as_str()),
                tx_hash,
                State::NotCharged,
            ),
            Decision::Pending(reason) => ("pending", Some(reason.as_str()), None, State::Submitted),
        };
        assert_eq!(decision, expected["decision"].as_str().unwrap(), "{name}");
        assert_eq!(reason, expected["reason"].as_str(), "{name}");
        assert_eq!(
            tx_hash.as_ref().map(Hash32::as_str),
            expected["txHash"].as_str(),
            "{name}"
        );

        journal.reconcile(&evidence, NOW).unwrap();
        let status = journal.status(&profile("buyer"), &id, NOW).unwrap();
        assert_eq!(status.state, state, "{name}");
        assert_eq!(status.tx_hash, tx_hash, "{name}");
    }
}
