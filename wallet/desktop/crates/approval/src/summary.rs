//! What the native window shows. Only checked values and our own words: no text of the market or of an agent.

use crate::request::{Action, NETWORK, Request};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    /// The program that asks.
    pub agent: &'static str,
    pub network: &'static str,
    /// Whole addresses. A shortened one can be imitated.
    pub market: String,
    pub buyer: String,
    pub entry: u64,
    /// Unix seconds. After it the window closes and nothing can be signed.
    pub deadline: u64,
    pub details: Details,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum Details {
    Pay {
        round: u64,
        seller: String,
        amount: String,
        maximum_loss: String,
        warning: &'static str,
    },
    Open {
        warning: &'static str,
    },
}

const PAY_WARNING: &str = "You can lose the whole amount. Your signature names the amount and the market, not the \
    forecast: the market itself assigns the payment to this entry.";
const OPEN_WARNING: &str = "Free, no payment. The agent named here will read this forecast.";

impl Summary {
    pub(crate) fn new(request: &Request, deadline: u64) -> Self {
        let (entry, buyer, details) = match &request.action {
            Action::Pay(payment) => {
                let amount = payment.authorization.value.as_usdc();
                let details = Details::Pay {
                    round: payment.round_id.0,
                    seller: payment.seller.to_string(),
                    maximum_loss: amount.clone(),
                    amount,
                    warning: PAY_WARNING,
                };
                (&payment.entry, &payment.authorization.from, details)
            }
            Action::Open(opening) => {
                let details = Details::Open {
                    warning: OPEN_WARNING,
                };
                (&opening.entry, &opening.buyer, details)
            }
        };
        Self {
            agent: request.caller.client.name(),
            network: NETWORK,
            market: entry.market.to_string(),
            buyer: buyer.to_string(),
            entry: entry.id,
            deadline,
            details,
        }
    }

    /// One line for the dialog of the system.
    pub(crate) fn sentence(&self) -> String {
        match &self.details {
            Details::Pay { amount, .. } => format!("pay {amount} for forecast {}", self.entry),
            Details::Open { .. } => format!("show forecast {} to {}", self.entry, self.agent),
        }
    }
}
