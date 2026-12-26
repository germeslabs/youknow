# W16 · Disconnect, erase and reconnect one profile

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W14, W15

**Downstream work** W18

## Outcome

Let an owner stop signing immediately or remove a single profile without losing sight of an outstanding authorization.

**Primary paths** `wallet/src/wallet/service/`, `wallet/src/wallet/storage/`, `wallet/desktop/`, `wallet/src/config/`, `wallet/tests/profiles/`

## Scope

The TypeScript Wallet Service owns the profile state machine and SQLite recovery records. Disable the profile durably before requesting native cleanup. The Rust host invalidates pending authorizations, stops the CDP child and erases the OS store entries when deletion is requested. Coordinate retries by generation. Neither process may re-enable a partially deleted profile on restart.

Add native settings actions with separate explanations for disconnect, local deletion and Coinbase revocation. Show any unresolved purchase first. Explain why the same address is needed to open a forecast and why local deletion cannot cancel an issued authorization or remove downloaded originals.

## Lifecycle cases

| Action | Persistent effect | Recovery |
| --- | --- | --- |
| Disconnect | Disabled generation, credentials retained | Re-select, reopen store, confirm address and policies |
| Delete | Disable first, invalidate pending operations, remove secrets, binding and caches | Reopen and verify absence, handle partial deletion explicitly |
| Import an address with no reliable history | No permission to spend immediately | Wait out the maximum authorization window, then reconcile independently |

Handle disconnect before signature, while a child is running and after transmission. Invalidate outstanding replies before releasing the old generation. Explain what remains outside the app, including original downloaded files and Coinbase access. Provide revocation guidance without changing unrelated keys. Avoid retaining secret material or silently recreating deleted profile state. Test deletion while the service is locked and a successful retry after restart.

## Acceptance tests

- [ ] Disconnect cancels approvals, ends active CDP processes, clears session data and stays disabled across restart. Credentials remain available only after explicit reactivation and fresh verification.
- [ ] Deletion disables first, removes that profile’s stored secrets, bindings and cache, then verifies absence after reopening the store. Partial failure returns `delete_pending`, remains disabled and supports retry. Other profiles stay intact.
- [ ] Test disconnect during approval and after submission. On reimport with no history, wait out the maximum previous signature window and reconcile spending and purchases before enabling another payment. Unresolved results require manual review.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
