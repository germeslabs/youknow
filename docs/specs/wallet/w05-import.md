# W05 · Import and store buyer credentials atomically

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W04

**Downstream work** W06, W07, W08, W09

## Outcome

Let the owner connect an existing CDP buyer project without putting secrets in chat, web content or client configuration.

**Primary paths** `wallet/desktop/src-tauri/`, `wallet/src/config/`, `wallet/tests/import/`

## Scope

Keep credential bytes and paths inside the native import flow. Only the Rust host can read the resulting secrets for an authorized CDP child. Expose a staged profile identifier and safe state to the TypeScript Wallet Service. Test staging with a simulated W09 address selection. In integration W09 completes the binding and W10 controls spending eligibility.

Use the Tauri Rust host for the native file picker, parser and OS store for the Secret API Key JSON plus Wallet Secret or one strictly defined buyer file with three fields. Store the complete set through an explicit OS store adapter restricted to the app. Separate installations, roles, networks and profiles. Stage imports until an address is confirmed.

## Import transaction

The native picker accepts a Secret API Key JSON and Wallet Secret from the same buyer project, or an explicitly supported buyer file with exactly `CDP_KEY_ID`, `CDP_KEY_SECRET` and `CDP_WALLET_SECRET`. Specify the native export field mapping and size limits in tests. Never evaluate a shell file. Reject ambiguous encodings, duplicate fields, unknown roles and unexpected input. Keep file paths and bytes outside UI events and configuration.

Probe the store, stage all values under a fresh generation, read back and verify completeness, then activate only after W09 confirms the buyer. A failed replacement must not corrupt the previous generation. Quarantine partial writes until cleanup succeeds. Simulate interruption at every boundary. Report a blocked store without attempting a fallback. This ticket uses a fake store and defines a conformance suite for the three OS adapters.

## Acceptance tests

- [ ] Validate the entire input as data. Reject duplicate keys, extra fields, wrong roles, incomplete sets and mismatched projects where verifiable. Never request an EVM key, seed or admin credential.
- [ ] Verify full readback, roll back partial writes and block incomplete profiles. Cover locked, missing, corrupt and denied stores, including a lock between approval and signing. Return `wallet_locked` or `storage_unavailable` without fallback to files, cached data or parent environment.
- [ ] Use synthetic markers to check the webview, IPC, diagnostics and settings. Keep original files untouched and warn about downloads, backups and agent-readable copies.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
