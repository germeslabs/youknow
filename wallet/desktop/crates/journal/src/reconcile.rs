//! Decides from the chain alone what happened to a payment.
//!
//! The balance of the wallet is not an input: it also changes for other reasons. A transfer counts only when it belongs
//! to the nonce of this payment.

use crate::types::{Address, EntryRef, Hash32, OperationId};

/// What to look up on the chain.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReconcileRequest {
    pub operation_id: OperationId,
    pub entry: EntryRef,
    pub buyer: Address,
    pub token: Address,
    pub nonce: Hash32,
    /// USDC base units.
    pub price: u128,
    /// USDC refuses the authorization in a block with this time or a later one.
    pub valid_before: u64,
}

/// Facts read at one block. If a read failed, there is no evidence: do not fill the gap with "unused" or "not bought".
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChainEvidence {
    /// The request that these facts answer, unchanged.
    pub request: ReconcileRequest,
    pub block_time: u64,
    /// The block is at or below the `safe` block of the chain, so a reorganization will not undo it.
    pub block_is_safe: bool,
    pub authorization: Authorization,
    /// `accounted(buyer, nonce)` of the market: a purchase, a commit or a return has used this payment.
    pub accounted: bool,
    pub purchase: Purchase,
    /// Transaction with `InterceptedReturned` for this buyer and nonce.
    pub returned: Option<Hash32>,
}

/// `authorizationState(buyer, nonce)` of USDC and the event that explains it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Authorization {
    Unused,
    /// Used, but the event was not found yet.
    UsedWithoutEvent,
    /// `AuthorizationUsed` followed by the `Transfer` of the same payment.
    Transferred {
        tx_hash: Hash32,
        to: Address,
        amount: u128,
    },
    /// `AuthorizationCanceled`: the nonce is gone and no money moved.
    Cancelled {
        tx_hash: Hash32,
    },
}

/// `purchaseOf(entryId, buyer)` of the market and its `ForecastBought` event.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Purchase {
    NotBought,
    BoughtWithoutEvent,
    Bought { tx_hash: Hash32 },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Decision {
    /// This payment bought this entry.
    Verified { tx_hash: Hash32 },
    /// Money moved without the expected purchase. Keeps blocking a new payment.
    Conflict {
        tx_hash: Hash32,
        reason: ConflictReason,
    },
    /// This payment can never take money, or the money is back.
    NotCharged {
        tx_hash: Option<Hash32>,
        reason: NotChargedReason,
    },
    /// Not known yet. Ask again later.
    Pending(PendingReason),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConflictReason {
    /// The transfer has another receiver or amount than the payment.
    UnexpectedTransfer,
    /// The money reached the market outside its functions. The organizer can return it.
    NotAccounted,
    /// The market took the payment for something else than this entry.
    NoMatchingPurchase,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotChargedReason {
    AuthorizationExpired,
    AuthorizationCancelled,
    /// The payment expired unused and the buyer has the entry from another payment.
    BoughtOtherwise,
    Returned,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PendingReason {
    AuthorizationStillValid,
    AwaitingSafeBlock,
    AwaitingEvents,
}

impl ConflictReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::UnexpectedTransfer => "unexpected_transfer",
            Self::NotAccounted => "payment_not_accounted",
            Self::NoMatchingPurchase => "no_matching_purchase",
        }
    }
}

impl NotChargedReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::AuthorizationExpired => "authorization_expired",
            Self::AuthorizationCancelled => "authorization_cancelled",
            Self::BoughtOtherwise => "bought_otherwise",
            Self::Returned => "payment_returned",
        }
    }
}

impl PendingReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::AuthorizationStillValid => "authorization_still_valid",
            Self::AwaitingSafeBlock => "awaiting_safe_block",
            Self::AwaitingEvents => "awaiting_events",
        }
    }
}

/// `NotCharged` allows a new payment and `Conflict` calls a person, and both are final, so they need a safe block.
/// `Verified` does not: it keeps blocking, so a reorganization cannot lead to a second payment.
pub fn decide(evidence: &ChainEvidence) -> Decision {
    let request = &evidence.request;
    let when_safe = |decision| {
        if evidence.block_is_safe {
            decision
        } else {
            Decision::Pending(PendingReason::AwaitingSafeBlock)
        }
    };
    let release = |tx_hash: Option<&Hash32>, reason| {
        when_safe(Decision::NotCharged {
            tx_hash: tx_hash.cloned(),
            reason,
        })
    };
    if let Some(tx_hash) = &evidence.returned {
        return release(Some(tx_hash), NotChargedReason::Returned);
    }
    match &evidence.authorization {
        Authorization::Unused if evidence.block_time < request.valid_before => {
            Decision::Pending(PendingReason::AuthorizationStillValid)
        }
        Authorization::Unused if evidence.purchase == Purchase::NotBought => {
            release(None, NotChargedReason::AuthorizationExpired)
        }
        Authorization::Unused => release(None, NotChargedReason::BoughtOtherwise),
        Authorization::UsedWithoutEvent => Decision::Pending(PendingReason::AwaitingEvents),
        Authorization::Cancelled { tx_hash } => {
            release(Some(tx_hash), NotChargedReason::AuthorizationCancelled)
        }
        Authorization::Transferred {
            tx_hash,
            to,
            amount,
        } => {
            let conflict = |reason| {
                when_safe(Decision::Conflict {
                    tx_hash: tx_hash.clone(),
                    reason,
                })
            };
            if *to != request.entry.market || *amount != request.price {
                return conflict(ConflictReason::UnexpectedTransfer);
            }
            if !evidence.accounted {
                return conflict(ConflictReason::NotAccounted);
            }
            match &evidence.purchase {
                Purchase::Bought { tx_hash: bought } if bought == tx_hash => Decision::Verified {
                    tx_hash: tx_hash.clone(),
                },
                Purchase::BoughtWithoutEvent => Decision::Pending(PendingReason::AwaitingEvents),
                Purchase::Bought { .. } | Purchase::NotBought => {
                    conflict(ConflictReason::NoMatchingPurchase)
                }
            }
        }
    }
}
