//! One decision of the owner for one signature.
//!
//! The Wallet Service in TypeScript checks the order, the policy and the forecast. This crate decides only whether the
//! owner has approved exactly this request, and lets it be signed once. It knows no rules of the market.
//!
//! [`Gate::ask`] gives a [`Prompt`] for the native window. After [`Prompt::approve`] the service checks everything again
//! and repeats its whole request to [`Gate::take`], which gives one [`SigningPermit`]. Nothing here signs.

mod gate;
mod request;
mod summary;
mod values;

pub use gate::{
    Gate, NoOwnerCheck, OwnerCheck, OwnerQuestion, OwnerRefusal, Prompt, Refusal, SigningPermit,
};
pub use request::{Action, Authorization, Caller, Client, Opening, Payment, Profile, Request};
pub use request::{SIGN_MESSAGE, SIGN_TYPED_DATA, SignCall};
pub use summary::{Details, Summary};
pub use values::{Address, Amount, Hash32, Number, Reference, RequestId};
