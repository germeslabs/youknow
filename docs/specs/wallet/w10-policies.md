# W10 · Check effective Coinbase policies before signing

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W09

**Downstream work** W12

## Outcome

Block signing until the service can prove that the active project and account rules restrict the chosen buyer.

**Primary paths** `wallet/src/wallet/policies/`, `wallet/src/wallet/providers/coinbase/`, `wallet/tests/policies/`

## Scope

Implement the policy evaluator in the TypeScript Wallet Service under `wallet/src/wallet/policies/`. Consume typed responses from the W09 client. Pass only the approval context and policy revision to the Rust host for binding. Keep policy interpretation in one place. Discover all applicable policies, check their actual attachment and active status, and document the minimal read and signing privileges. Allow only the approved test USDC transfer to pinned markets within a per-purchase cap and the full six-line opening message for an eligible market. Keep old purchase openings independent from permission to pay a new market.

## Decision table

| Effective evidence | Required behavior |
| --- | --- |
| Verified project and account attachments, active rules and exact approved scope | Return a typed decision bound to address, market, action, cap and policy revision |
| Missing permissions, unknown operation, paused rule, insufficient evidence, stale revision or changed address | Invalidate the decision and refuse locally |
| Overlapping deny and allow | Refuse the affected operation |
| Explicit provider refusal | Preserve the refusal class without forwarding sensitive provider text |
| Market retired for payment | Permit only eligible openings under the separate disclosure policy |

Verify whether `cdp_policy_engine_policies_get` plus the selected account actually establishes all active project and account constraints. If further read permissions are needed, document the minimum and keep signing disabled until established. Never retrieve an admin key or alter policies. Re-read before each signature. The per-payment limit is not a daily budget.

Use fake responses in CI. In a dedicated owner-authorized environment require evidence that Coinbase itself rejects the disallowed test cases, rather than merely observing local validation failure. A generic expiration error is insufficient proof.

## Acceptance tests

- [ ] Test missing or paused rules, unknown schemas, conflicting rejects, unreadable project policy, excess amount, extra payee and address changes. Fail with `policy_unverified` when evidence is insufficient and `policy_denied` on actual refusal.
- [ ] Confirm that raw hash, transaction signing, sending, export and policy administration are unavailable to the buyer. Do not infer rejection from a missing rule. Keep administrative setup outside the app.
- [ ] Document a separate authorized test-project check for independent CDP refusal of a wrong recipient, excessive amount, altered message and raw hash. Use only expired payment fixtures and verify refusal codes. No live access in CI.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
