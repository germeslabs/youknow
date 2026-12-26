# W13 · Recover purchases without duplicate charges

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W11

**Downstream work** W14

## Outcome

Ensure two clients, a crash or a lost response cannot cause a second payment for the same buyer and entry.

**Primary paths** `wallet/src/wallet/storage/`, `wallet/src/wallet/service/`, `wallet/src/tools/`, `wallet/tests/recovery/`

## Scope

Design a local transactional journal and `get_purchase_status(operationId)`. Reserve one operation per chain, market, buyer and entry across clients and profiles. Track identity, nonce, time bounds, state and public receipt metadata. Persist uncertainty atomically before the first submission. Never store signatures, credential material, forecast contents or raw requests.

## Atomic transitions and restart tests

Implement the SQLite journal, migrations and recovery in TypeScript under `src/wallet/storage/`. The Wallet Service is the sole database owner. The stdio process requests status by typed IPC. The Rust host and React never open the journal. Reserve the buyer and entry first, then attach the nonce atomically after the order is prepared. Enforce a cross-client active reservation by chain, market, buyer and entry, plus a unique active nonce per network, token and buyer. Keep profile ownership for status reads separate from duplicate prevention. Use a versioned schema and test startup after an interrupted migration.

| Interruption point | Next safe action |
| --- | --- |
| Before consent and before any send attempt | Cancel without issuing a signature |
| Persistence fails before handoff | Do not contact the market with a signature |
| Uncertainty persisted, network outcome unknown | Reconcile, even if the process may have stopped before transmission |
| Same live operation receives queued or sent | Permit only the original in-memory pair to be retried by W14 |
| No signature after restart | Query chain evidence only, keep the reservation |
| Payment used without matching purchase | Preserve a public transaction reference for manual resolution and block another payment |

If the first reply containing the ID is lost, a repeated request by the same profile returns the active operation ID without another signature. A different profile sharing the address gets a safe conflict without the ID. Exercise concurrent processes with the same buyer, two buyers sharing an entry and a guessed operation ID from another profile. Inject process loss at each row. Do not infer payment from a balance change alone.

## Acceptance tests

- [ ] Concurrent calls from Codex and Claude Code create one reservation. A storage failure stops submission. Only the owning profile can read status, entry link, transaction hash and opening time.
- [ ] Cover `queued`, `sent`, `done`, `failed`, response loss and a crash before or after submission. After restart return `pending_verification` and block a new payment. An upstream failure does not invalidate an authorization.
- [ ] Reconcile against nonce usage, balance changes and on-chain purchase evidence. Distinguish submission expiry from `validBefore`. Flag funds moved without the expected purchase for manual refund review. Never initiate a fresh payment during recovery.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
