# W04 · Connect the Tauri setup window over private IPC

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W01

**Downstream work** W05, W17

## Outcome

Allow `setup_wallet()` to open one trusted setup window. The user controls setup in the desktop app.

**Primary paths** `wallet/src/wallet/service/`, `wallet/desktop/`, `wallet/src/ipc/`, `wallet/src/tools/`, `wallet/src/config/`

## Scope

Build the Tauri 2 and React shell in `wallet/desktop/`. The Rust host starts and supervises a separate packaged TypeScript Wallet Service. Both clients share that service while each launches its own TypeScript stdio process. Define private, peer-checked IPC bound to an installation and profile with typed operations. Keep `src/config/` free of secrets. Provide setup, status and settings views using simulated states.

## Window and service lifecycle

Implement separate, versioned channels for stdio-to-service wallet actions and service-to-Rust native operations. Never pass the CDP channel to React or stdio. Allow setup and safe unconfigured status on first launch before a wallet exists. Use W01 fakes until W03 and the native adapters are available. Verify both clients can reconnect after a service restart without creating two journal owners.

Separate the client stdio lifetime from the desktop service. Test cold start, focusing an existing window, two clients opening setup together and a lost service connection. Associate an action with its verified requesting client and profile. Keep configuration limited to non-secret routing information.

Expose setup, status, consent preview and settings states with fixture data. Use a local-only webview with narrowly scoped capabilities. A button may request a native action. Only the owner may supply consent or choose a file in the native interface. Reject stale responses and invalidate requests when the profile changes. Keep platform peer checks injectable until W06–W08. Review CODEOWNERS for the new interface directory.

## Acceptance tests

- [ ] Repeated setup calls focus the same window and return only setup state. A missing service gives a recoverable message while public reads work.
- [ ] Reject an unrelated process, wrong profile, unknown fields and any request containing a file path, command, arbitrary signing payload or approval. No public localhost HTTP listener.
- [ ] React cannot read credentials, execute shell commands or approve through the agent channel. Restrict Tauri capabilities and test the packaged IPC boundary.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
