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

## Acceptance tests

- [ ] Cancellation, timeout, profile switch, disconnect, policy or order changes and replay cannot produce a signature. Agent tools cannot approve. Enforce the owner-presence decision from the isolation tests.
- [ ] Rust supplies the Wallet Secret only to the approved short-lived child. No YouKnow TypeScript process receives CDP credentials. Restrict it to the verified typed data or reconstructed opening message. Close pipes, terminate the child and clear buffers on every exit path.
- [ ] In the TypeScript Wallet Service, use `viem` to verify the recovered address and required signature format, including 65 bytes, low-s and v of 27 or 28 for EOA payment. Return signatures only to the service in memory. Test both paths with synthetic fixtures.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
