# W18 · Package the wallet for macOS, Windows and Linux

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W06, W07, W08, W16, W17

**Downstream work** W19

## Outcome

Provide self-contained candidate builds for all three operating systems. An owner can install, register a client and read rounds on a clean machine.

**Primary paths** `wallet/desktop/`, `wallet/package.json`, `.github/workflows/`, `wallet/README.md`

## Scope

Package the Tauri 2 Rust host, React UI, two separate TypeScript entry points (stdio MCP and Wallet Service), their pinned Node 26 runtime and the verified CDP CLI artifact. Include and test the service's SQLite runtime and migrations. Only the native host starts the managed service and CDP children. Record the supported OS, CPU, runtime and client versions chosen in W01. Build a release candidate for each declared target. Keep store publication, distribution and live payments outside this task.

## Packaging and verification

- Pin each dependency and its expected provenance. Resolve installed binaries from the trusted package location. Verify that the app does not depend on a global Node, pnpm, shell setup, developer checkout or runtime download. Reject a missing or substituted CDP binary while retaining public reads.
- For macOS, verify the signed application identity, entitlements and Keychain continuity. For Windows, verify executable trust, path quoting and the correct user context. For Linux, verify the actual package dependencies, desktop integration and supported Secret Service session. Document the chosen signing and distribution mechanism for each target.
- Test an upgrade while a profile is disabled or a purchase has an uncertain outcome. Preserve both safeguards. Verify migration before using the existing store. Cleanly shut down child processes and remove only managed registrations on uninstall. Explain the separate local deletion operation before removing access to the app.
- Run build and smoke jobs without exposing signing credentials to untrusted PRs. Capture artifact identifiers, versions, checksums and the tested permission mode. Missing signing infrastructure is a recorded blocker, never evidence of release readiness.

## Acceptance tests

- [ ] All three target families produce installable test artifacts. On each clean OS, launch the desktop UI, register both clients, read a round and restart.
- [ ] A controlled upgrade preserves the address, Keychain or equivalent access restrictions and payment reservations. A failed update cannot enable signing in a previously disabled profile.
- [ ] Inspect artifacts for bundled credentials, developer paths, fixtures and debug settings. Confirm distinct processes, restricted service IPC and no private modules in the stdio or webview bundle. Verify clean removal and publish no release from this task. Supply the exact candidate identifiers to W19.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
