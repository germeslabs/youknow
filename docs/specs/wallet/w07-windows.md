# W07 · Protect the buyer profile on Windows

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W02, W05

**Downstream work** W12, W18

## Outcome

Support the buyer workflow on Windows in the first release. Provide a Tauri Rust adapter for the common store and presence contracts.

**Primary paths** `wallet/desktop/src-tauri/ (Windows adapter)`, `wallet/tests/platform/windows/`

## Scope

Use Windows Credential Manager for the selected user. Check actual per-entry limits with synthetic material in the expected encoding. If staging multiple entries, make activation atomic. Scope named pipes to the intended session and verify the peer separately. Verify a fresh owner check such as Windows Hello in the supported client modes. A current-user credential alone does not prove isolation.

## Integration steps

1. Implement the W05 store contract for Windows with explicit backend selection. Separate installation, role, network, profile generation and pinned address. Handle a lock before an operation and a lock after the consent window opens.
2. Apply W02's peer and owner-presence checks in the Rust host. Verify the packaged TypeScript Wallet Service peer separately from the agent-launched stdio peer. Return only typed state to the service. Never expose a generic secret reader. Bind any positive result to the exact action, generation and lifetime. Reject stale decisions on reconnect.
3. Run the conformance suite on Windows using fixtures. Cover access denied, partial credential write, oversized input, wrong session, unrelated process under the same user and an unavailable presence mechanism. Keep the provider simulated until W09 and W12 are available. Recheck the final packaged identity in W18–W19.

If the same user can reach credentials or approve with agent automation, mark that environment blocked. Keep public reads operational and explain the missing protection. Do not add a plaintext fallback or silently weaken the policy.

## Acceptance tests

- [ ] Record the Windows version, architecture and client permission mode. Demonstrate successful import, restart, full readback and removal using only markers. Verify a second profile is untouched.
- [ ] Simulate the platform-specific failures above. Verify no signer request, cached secret reuse or file fallback occurs. Restoration requires a fresh account and policy check.
- [ ] An unbound peer, stale request, automated approval or absent presence check cannot authorize a signature. Record any blocked mode in the support matrix.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
