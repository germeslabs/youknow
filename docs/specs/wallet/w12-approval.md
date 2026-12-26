# W12 · Require owner approval for each signature

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W06, W07, W08, W10, W11

**Downstream work** W14, W15

## Outcome

Give the owner a clear decision for each payment or forecast disclosure and bind that decision to a single immutable request.

**Primary paths** `wallet/desktop/`, `wallet/src/wallet/signing/`, `wallet/tests/approval/`

## Scope

Use native confirmation in `wallet/desktop/` and a service-only coordinator in `src/wallet/signing/`. Display full buyer and market addresses, network, entry, exact USDC amount, risk and deadline for payment. Show a separate free disclosure request that names the receiving agent. Recheck the credential store, account, policy, order and time after approval.

## One decision per operation

Bind consent to a locally generated request ID, profile generation, verified requesting client, exact normalized payload, action, deployment, deadline and policy revision. Consume it atomically once. Replacing a field or reusing an earlier window must never authorize work. An agent-visible token cannot substitute for native verification.

For payment, show `50000` as 0.05 USDC, disclose maximum loss and the market's remaining discretion over the entry. Call only `cdp_evm_accounts_sign_typed_data` with address and checked EIP-712 fields. For opening, require a separately prepared local message and use only `cdp_evm_accounts_sign_message`. Do not accept raw signing data from IPC.

Keep the signer child short-lived with a fresh environment. Test lock, policy revision change, disconnect and timeout before and during the call. Discard late results after cancellation. Separate signature creation from submission. W14 and W15 own the latter.

## Acceptance tests

- [ ] Cancellation, timeout, profile switch, disconnect, policy or order changes and replay cannot produce a signature. Agent tools cannot approve. Enforce the owner-presence decision from the isolation tests.
- [ ] Only the approved short-lived child receives the Wallet Secret. Restrict it to the verified typed data or reconstructed opening message. Close pipes, terminate the child and clear buffers on every exit path.
- [ ] Use established libraries to verify the recovered address and required signature format, including 65 bytes, low-s and v of 27 or 28 for EOA payment. Return signatures only to the service in memory. Test both paths with synthetic fixtures.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
