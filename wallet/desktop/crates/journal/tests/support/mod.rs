#![allow(dead_code, reason = "each test file uses a part")]

use std::path::Path;
use std::time::Duration;

use youknow_wallet_journal::{
    Address, Authorization, ChainEvidence, CheckedOrder, EntryRef, Hash32, Journal, OpenOptions,
    OperationId, OrderId, ProfileKey, Purchase, ReconcileRequest, Reservation,
};

pub const MARKET: &str = "0xbc998949ca83db2b051a9fe3d9332c66830d9093";
/// The example of W01: 100 seconds to the start, submission until 70, authorization until 95.
pub const NOW: u64 = 1_800_000_000;
pub const SUBMIT_BEFORE: u64 = NOW + 70;
pub const VALID_BEFORE: u64 = NOW + 95;
pub const START: u64 = NOW + 100;

pub fn open(path: &Path) -> Journal {
    let options = OpenOptions {
        create: true,
        busy_timeout: Duration::from_secs(20),
    };
    Journal::open(path, options, NOW).unwrap()
}

pub fn profile(name: &str) -> ProfileKey {
    ProfileKey {
        installation_id: "install-1".into(),
        profile_id: name.into(),
        generation: 1,
    }
}

pub fn entry(id: u32) -> EntryRef {
    EntryRef::parse(&format!("84532/{MARKET}/{id}")).unwrap()
}

pub fn address(byte: &str) -> Address {
    Address::parse(&format!("0x{}", byte.repeat(20))).unwrap()
}

pub fn hash(byte: &str) -> Hash32 {
    Hash32::parse(&format!("0x{}", byte.repeat(32))).unwrap()
}

pub fn order(nonce: &str) -> CheckedOrder {
    CheckedOrder {
        order_id: OrderId::parse("order-1").unwrap(),
        token: address("05"),
        nonce: hash(nonce),
        price: 1_000_000,
        valid_after: 0,
        valid_before: VALID_BEFORE,
        submit_before: SUBMIT_BEFORE,
        opens_at: START,
    }
}

pub fn reserve(journal: &mut Journal) -> OperationId {
    match journal
        .reserve(&profile("buyer"), &entry(7), &address("b1"), NOW)
        .unwrap()
    {
        Reservation::Created(id) => id,
        other => panic!("{other:?}"),
    }
}

pub fn awaiting_consent(journal: &mut Journal) -> OperationId {
    let id = reserve(journal);
    journal.record_checked(&id, &order("11"), NOW).unwrap();
    journal.request_consent(&id, NOW).unwrap();
    id
}

pub fn submitted(journal: &mut Journal) -> OperationId {
    let id = awaiting_consent(journal);
    let permit = journal.begin_submission(&id, NOW).unwrap();
    assert_eq!((permit.operation_id(), permit.nonce()), (&id, &hash("11")));
    id
}

/// A safe block after the end of the authorization, which was never used.
pub fn expired_unused(request: ReconcileRequest) -> ChainEvidence {
    ChainEvidence {
        block_time: request.valid_before,
        block_is_safe: true,
        authorization: Authorization::Unused,
        accounted: false,
        purchase: Purchase::NotBought,
        returned: None,
        request,
    }
}

pub fn bought(request: ReconcileRequest) -> ChainEvidence {
    ChainEvidence {
        block_time: NOW + 20,
        authorization: Authorization::Transferred {
            tx_hash: hash("aa"),
            to: request.entry.market().clone(),
            amount: request.price,
        },
        accounted: true,
        purchase: Purchase::Bought {
            tx_hash: hash("aa"),
        },
        ..expired_unused(request)
    }
}
