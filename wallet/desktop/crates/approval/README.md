# Approval

Library of the desktop host: one decision of the owner for one signature. Specification:
[W12](../../../../docs/specs/wallet/w12-approval.md). It signs nothing, starts no process and knows no rules of the market.
The Wallet Service in TypeScript checks the order and the policy and coordinates the steps.

## Order of calls

`Gate::ask` → native window with `Prompt::summary` → `Prompt::approve` → the service checks everything again →
`Gate::take` with the whole request → `SigningPermit::claim` → Coinbase → `SigningPermit::release`.

- The approval is bound to every field of the request. `take` compares them all and uses the approval up, also when it
  refuses. A repeat, also with the right fields, is refused.
- The service sends fields, never a text or typed data. The host builds what is signed from the fields that the window
  showed. `claim` passes that one call to the child process once.
- `cancel`, `disconnect`, `invalidate_profile` and `invalidate_all` withdraw a request at any step. `cancelled()` fires, so
  the window closes and the child process stops. `release` drops a signature that comes after that or after the deadline.
- An approval ends at its deadline, and after 300 seconds at the latest, by the clock of this computer. The deadlines of
  the block time are checked by the service.
- At most 16 requests wait for the owner, 4 of them from one connection. `ask` refuses the next one with `rate_limited`.

Formats, texts and refusals are in [`approvals.json`](../../../tests/vectors/approvals.json).

## Rules for the caller

- **Signing is off.** `NoOwnerCheck` is the only `OwnerCheck` here, and it approves nothing. A real one comes with W06, W07
  and W08 after the isolation tests of W02. It gets one line of text, the deadline and a token that closes its dialog.
- Only the native window gets a `Prompt`. The page and the channels must not reach `approve`.
- The host calls the withdrawing functions itself when the store locks, a profile changes or a connection ends. It does
  not wait for the service to say so.
- Close the window and stop the child process at `deadline()`. The library refuses late results, but has no timer. For the
  window `ConsentDesk` in `src-tauri/src/consent.rs` does it.

## Tests

`cargo test -p youknow-wallet-approval` in `wallet/desktop/`. `wallet/tests/approval/` compares the examples with the
definitions of the market.
