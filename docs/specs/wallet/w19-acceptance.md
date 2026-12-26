# W19 · Verify the first release across six client and OS combinations

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W18

**Downstream work** First-release decision

## Outcome

Make a supported-client claim only after the packaged desktop, local stdio server, private CDP process and real market have been checked together.

**Primary paths** `wallet/tests/acceptance/`, `wallet/README.md`, `docs/specs/wallet/`

## Scope

Trace both TypeScript processes separately on each OS. Only the Rust host and the intended CDP child may handle credential markers. Only the TypeScript Wallet Service may receive an approved signature from the host and submit it to the pinned market. Inspect both IPC channels, verify React and stdio see neither marker, and test journal recovery after restarting the service with both clients connected.

Add a repeatable acceptance suite in `wallet/tests/` with a fake CDP process, mock market, controlled RPC responses and marker credentials. Record results separately for Codex and Claude Code. Use #122 as prior two-server evidence only. Keep real credentials, live signatures and payments out of automation.

## Required evidence

| Check | Expected observation |
| --- | --- |
| Agent boundary | No secret or signature in discovery, agent IPC, webview, errors or model-visible data |
| Market boundary | Only permitted fields at the pinned endpoint, no credentials or redirect forwarding |
| Local persistence | No sensitive marker in configuration, process arguments, history, logs, crash output, journal or temporary files |
| Capability limits | No export, arbitrary signing, tool forwarding or caller-selected address |
| Store failure | A lock before launch or after confirmation stops all wallet operations while public reads work |
| Owner control | Cancellation, disconnect, deletion and recovery preserve other profiles and prevent a second payment |
| Coinbase enforcement | Independent policy rejection evidenced by the correct refusal class on expired payment fixtures and disallowed messages or hashes |

## First-release matrix

| OS | Codex | Claude Code |
| --- | --- | --- |
| macOS | Untested | Untested |
| Windows | Untested | Untested |
| Linux | Untested | Untested |

Record OS, architecture, client version, permission mode, exact candidate, CDP version and a sanitized evidence reference in every cell. Start with clean installation and one local MCP. Read rules, select from two addresses, cancel one quote, approve one purchase, poll through restart, open in the same client, verify disclosure, disconnect and erase. Test concurrent clients with one shared buyer separately. Never substitute a script for an in-client opening.

Keep automated fixtures separate from owner-approved testnet runs. A missing OS, unavailable owner verification or withheld test approval leaves a blocked cell. Full release requires six passes plus the seven checks above. A public-read-only result is useful evidence but insufficient for buyer support.

## Acceptance tests

- [ ] Verify all eight tools and no arbitrary export, signing or pass-through. Check MCP traffic, notifications, market requests, redirects, CLI history, diagnostics, settings and temporary files for markers. Only the required signature may reach the intended market endpoint.
- [ ] Exercise locked storage, cancellation, changed rules, tampered quote and proof, two buyers, concurrent clients, restart, deletion and recovery. Verify independent Coinbase refusals against an isolated project with owner authorization.
- [ ] On each supported client, separately require explicit owner approval for a Base Sepolia test purchase and opening. Record only safe evidence, versions and pass, fail or blocked status. Publish a support matrix and troubleshooting steps. Keep signing disabled in unverified modes.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
