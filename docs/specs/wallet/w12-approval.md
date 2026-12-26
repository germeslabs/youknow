# W12 · Require owner approval for each signature

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W06, W07, W08, W10, W11

**Downstream work** W14, W15

## Outcome

Give the owner a clear decision for each payment or forecast disclosure and bind that decision to a single immutable request.

**Primary paths** `wallet/desktop/`, `wallet/src/wallet/signing/`, `wallet/tests/approval/`

## Scope

Coordinate signing in the TypeScript Wallet Service under `src/wallet/signing/`. Verify W09 with W11's real ChainReader before enabling signing. Rust owns the native confirmation, user-presence check, one-use binding and CDP child lifecycle. Coinbase signs. Display full buyer and market addresses, network, entry, exact USDC amount, risk and deadline for payment. Show a separate free disclosure request that names the receiving agent. Recheck the credential store, account, policy, order and time after approval.

## One decision per operation

Bind consent to a locally generated request ID, profile generation, verified requesting client, exact normalized payload, action, deployment, deadline and policy revision. Consume it atomically once. Replacing a field or reusing an earlier window must never authorize work. An agent-visible token cannot substitute for native verification.

For payment, show `50000` as 0.05 USDC, disclose maximum loss and the market's remaining discretion over the entry. Call only `cdp_evm_accounts_sign_typed_data` with address and checked EIP-712 fields. For opening, require a separately prepared local message and use only `cdp_evm_accounts_sign_message`. Never accept signing payloads through agent or UI IPC. On the private service-to-host channel, permit only the typed request matching the approved immutable fields. Rust must reject changed data even if the request ID matches.

Keep the signer child short-lived with a fresh environment. Test lock, policy revision change, disconnect and timeout before and during the call. Discard late results after cancellation. Separate signature creation from submission. W14 and W15 own the latter.

## Implementation notes

The coordinator in [`wallet/src/wallet/signing/`](../../../wallet/src/wallet/signing) decides, the desktop host in Rust shows
the window, keeps the decision and starts the signer. **Nothing can be signed yet:** there is no working host, and without its
answer that the isolation is proven the coordinator does not even ask.

A payment takes two calls, so that the purchase can write to its journal between them:

1. `preparePayment` checks the isolation, the profile, the policy, the chain and the order. No window yet.
2. `signPayment` asks the owner, repeats all these checks, signs, verifies the signature, and reads the chain and the profile
   once more. The purchase then saves `submitted` and sends. A refusal means that nobody has got a signature.

`signOpening` does the same in one call. It takes only an opening made by `checkOpening`, and a consent to pay never covers it.

- **What crosses to the host.** The fields of `toApprovalPayload`, without a ready text or typed data: the host builds the window
  and the signed data from the same fields. Both sides are tested with
  [`approvals.json`](../../../wallet/tests/vectors/approvals.json).
- **One use.** The service sends the whole request again, built from the second check. The host compares it with the shown
  one and uses the decision up in the same step. A prepared payment is good for one question, and a repeated call gets
  `operation_in_progress`: the first one may still be running, so its reservation must stay.
- **Changes while the owner thinks.** A new policy revision is `policy_unverified`, also when the new rules would allow the
  payment. Another order, seller or forecast is `order_mismatch`. A new generation or a profile that is not ready is
  `cancelled`.
- **Deadline.** For a payment `min(submitBefore, validBefore - 1)`, for an opening `expiresAt`. The host may end it earlier.
- **Who asks.** A client that the system could not name is `unbound`: the window could not tell the owner who it is.
- **Stopping.** The signal of the caller, `invalidate` for a profile, a connection or everybody, the deadline and every
  failure void the decision on the host. A signature that arrives later is dropped.
- **Signature.** 65 bytes, a low `s`, `v` of 27 or 28, and the address of the buyer. Anything else is `provider_unavailable`.

## Acceptance tests

- [ ] Cancellation, timeout, profile switch, disconnect, policy or order changes and replay cannot produce a signature. Agent tools cannot approve. Enforce the owner-presence decision from the isolation tests.
- [ ] Rust supplies the Wallet Secret only to the approved short-lived child. No YouKnow TypeScript process receives CDP credentials. Restrict it to the verified typed data or reconstructed opening message. Close pipes, terminate the child and clear buffers on every exit path.
- [ ] In the TypeScript Wallet Service, use `viem` to verify the recovered address and required signature format, including 65 bytes, low-s and v of 27 or 28 for EOA payment. Return signatures only to the service in memory. Test both paths with synthetic fixtures.

## Desktop host

The one-use gate is the Rust library [`approval`](../../../wallet/desktop/crates/approval/README.md), the window is in
`wallet/desktop/src-tauri/src/consent/`. The coordinator asks, withdraws and signs, always with fields and never with a ready
text. The formats and the refusals are in [`approvals.json`](../../../wallet/tests/vectors/approvals.json).

- A changed order is `order_mismatch`. A changed caller, generation, policy or deadline, a repeat and a withdrawn request
  are `cancelled`. Too late is `consent_expired`.
- The page of the main window announces the first waiting request, and its button opens the consent window. Requests wait in
  a queue, so the owner decides about one at a time. At most 16 wait, 4 of them from one connection of an agent. The next
  one is `rate_limited`, and the owner is not asked.
- Rust draws the consent window. It is a web view of its own for the layout only: no script, no React, no permission of
  Tauri. Rust sees the answer as an attempt to follow one of its two links. A dialog of the system could not show whole
  addresses in order, and could not be closed at the deadline or after a withdrawal.
- "Decline" has the focus, so Enter does not pay. A click on "Pay" in the first 0.7 seconds does nothing. Closing the window
  is no answer: the request goes on waiting until its deadline.
- After "Pay" the system checks the owner, see `OwnerCheck` in the library. Until W06, W07 and W08 are connected, the only
  check refuses with `isolation_unverified`, and nothing can be signed.
- `ConsentDesk` in `src-tauri/src/consent.rs` is the `Approvals` of the host. Its `permit` gives `Cdp::open` the right to the
  one approved call. Not built yet: the process that signs, and the line in `Desk::new` that puts the desk into the host. Only Linux was tried with a real window.

To see it, in `wallet/`: `pnpm build`, then in `wallet/desktop/`
`YOUKNOW_WALLET_VIEW=ready YOUKNOW_WALLET_ASK=pay cargo run -p youknow-wallet-desktop --features simulation,tauri/custom-protocol`, or `open` instead
of `pay`.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
