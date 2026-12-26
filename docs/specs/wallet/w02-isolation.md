# W02 · Verify isolation across three desktop platforms

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W01

**Downstream work** W06, W07, W08

## Outcome

Decide whether the first build can safely enable wallet actions when the agent has terminal, file or UI access. Deliver a reproducible test and a recorded decision.

**Primary paths** `wallet/src/wallet/service/`, `wallet/src/ipc/`, `wallet/desktop/`, `wallet/tests/isolation/`

## Scope

Use a minimal test harness with separate TypeScript stdio and Wallet Service processes, a Rust host and a simulated CDP child. Test both IPC boundaries. Only the host and intended child may see credential markers. Only the Wallet Service may receive the child's test signature across the private host channel. Confirm the agent cannot impersonate the service or access its SQLite journal. Repeat on packaged artifacts in W18–W19.

Use only synthetic markers and a simulated signer. Compare the actual client permissions with the protections for the OS store, source files, the child process, IPC, logs and confirmation UI. Specify the supported installation and execution modes. Treat a direct CDP connection for the same wallet as a separate path to signing.

## Evidence required per environment

Create a row for macOS, Windows and Linux with each of Codex and Claude Code. Record supported versions, architecture, file and command permissions, UI automation capability, whether direct CDP access remains, native presence mechanism and result. Include one supported and one blocked-mode fixture. A profile ID or a shared user identity is insufficient proof of the caller.

Exercise a signed or equivalently packaged test build with non-secret markers. Check whether the agent can read the import source, request a store read, access child environment data or reuse a prior decision. Include the effect of client privilege changes after launch. Never inspect unrelated processes or real user credentials.

The output is a decision for each mode plus an automated guard contract for W06–W08. A negative decision completes the study but blocks wallet support until a new test demonstrates isolation. Do not infer a guarantee for one client from the other.

## Acceptance tests

- [ ] Run the checks under both Codex and Claude Code. Record OS, client versions, privileges, results and unresolved assumptions without raw logs or secrets.
- [ ] Demonstrate that an agent cannot authorize a request by driving the UI. Require fresh system owner verification or an independent device where needed.
- [ ] Any unproven isolation or direct signing access leaves only public market reads available. Include a negative test. Record a blocked result honestly, without enabling signing.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
