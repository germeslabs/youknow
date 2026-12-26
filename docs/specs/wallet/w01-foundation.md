# W01 · Define package boundaries, contracts and CI

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** [Layout PR 143](https://github.com/germeslabs/youknow/pull/143)

**Downstream work** W02, W03, W04, W11

## Outcome

Make the package reserved in #143 independently testable. Specify what the local agent, desktop service and market may exchange before adding any signing capability.

**Primary paths** `wallet/package.json`, `wallet/README.md`, `wallet/src/ipc/`, `wallet/src/wallet/service/`, `wallet/desktop/src-tauri/`, `wallet/tests/`, `package.json`, `.github/`, `deploy/Dockerfile.dockerignore`

## Scope

Keep the private pnpm package, Node 26 and ESM. Document the eight local tools, strict request and result schemas, error codes, state transitions and which process owns each directory. Enforce separate TypeScript and native responsibilities as specified below. Prevent imports from the agent or React into privileged modules. Use `@youknow/shared` for public market definitions or generate compatibility fixtures from it.

## Architecture decision · TypeScript wallet service and a small Tauri host

This split is agreed for the first release. Keep the private [workspace package](https://github.com/germeslabs/youknow/pull/143) with separate entry points and process lifetimes. Reuse the market's TypeScript definitions and tests. Limit Rust to native operations and enforcement at the OS boundary. Coinbase performs the actual signing.

| Runtime and path under `wallet/` | Responsibility | Excluded |
| --- | --- | --- |
| Agent-launched TypeScript stdio MCP · `src/server/`, `src/tools/` | Three public market reads, strict local tool schemas and a client of the wallet service | Private CDP transport, credential files, payment signatures and journal access |
| React and TypeScript webview · `desktop/src/` | Setup, public status and settings, request native dialogs | Credential bytes, direct CDP calls, shell, database and owner approval |
| Separate TypeScript Wallet Service · `src/wallet/service/` | One service instance per installation, shared by both clients. Owns profile state, order validation, policy decisions, signing coordination, market submission, proof checks and recovery | Raw CDP credentials, command execution on behalf of the agent and direct OS secret reads |
| Tauri 2 Rust host · `desktop/src-tauri/` | Native picker and import, system store, peer and owner verification, one-use approval, trusted process startup, private transport and cleanup | Trading rules, RPC, market protocol, policy evaluation and SQLite business state |
| Pinned Coinbase CDP MCP · private child of Rust | Read-only account or policy queries, or one approved signature | Direct agent access, inherited user profiles or a long-lived signing process |

### Process and data flow

1. Codex or Claude Code launches only the stdio executable. It can serve public reads without the desktop. Tauri starts and supervises the packaged Node 26 Wallet Service independently. The two TypeScript programs must never share a process or a privileged dependency graph.
2. Keep two separate private IPC channels for wallet work. The agent-facing one accepts only the five typed wallet actions. The service-to-host channel is bound to the verified service process and carries native requests and the restricted CDP transport. Neither an agent nor a webview may select a provider tool or use the second channel. Before there is a profile, permit setup and safe unconfigured status only.
3. The TypeScript CDP MCP client owns initialization, allowed tool schemas, request matching and result decoding. Rust starts the pinned CLI, supplies credentials from the OS store directly to that child, owns its pipes and enforces permitted methods for the operation. No generic CDP proxy or secret getter. No YouKnow TypeScript process receives CDP key material, including through inherited environment, diagnostics or IPC.
4. The service prepares and validates the exact request. Rust presents the native prompt, checks owner presence and binds one decision to the immutable request, caller, profile generation and deadline. After TypeScript rechecks the order and policy, Rust allows only the matching request once. A change or cancellation invalidates the decision. Rust checks the binding without reimplementing market rules.
5. A signature travels from the CDP child through the private host transport to the Wallet Service in memory. The service verifies it with `viem` and submits it directly to the pinned market. No signature goes to the agent, React, logs or SQLite. Kill the child and discard transient data on every exit. If isolation cannot be demonstrated, keep only public reads.

### Module ownership

- TypeScript uses `@youknow/shared` for deployments, ABI, nonce tags, opening messages and forecast hashing, `viem` for EVM reads and verification, and `zod` for schemas. No direct imports from `app/` or `worker/`. Keep public and service-only market operations in separate modules under `src/market/`.
- W04 owns service startup and IPC integration. W05–W08 implement native secret storage and platform controls. W09 owns the TypeScript provider in `src/wallet/providers/coinbase/` and its Rust process adapter. W10 owns TypeScript policy evaluation in `src/wallet/policies/`.
- W11 owns the working `ChainReader` in `src/wallet/blockchain/` and order verification in `src/security/`. W09 uses an injected reader until W11 lands. W12 checks their integration and owns the TypeScript coordinator in `src/wallet/signing/` and the native one-use gate. W13 owns SQLite, migrations and recovery in `src/wallet/storage/`.
- W01 defines shared versioned wire contracts under `src/ipc/` and public fixtures. Test both language bindings against the same examples. Check direct and transitive imports, re-exports and final bundles. Include negative fixtures that pull a service-only module into the agent or webview. Do not create a parallel Rust implementation of the TypeScript service.

## Version 1 contracts to freeze

Define these as testable interfaces with deterministic fakes. Leave network, credential and signing implementations to their owners. Exact language-level names may follow repository conventions.

| Interface | Contract | First consumer |
| --- | --- | --- |
| MarketClient | Public rules and rounds, separate service-only prepare/submit and challenge/open methods. Fix endpoint and refuse redirects | W03, W14, W15 |
| WalletService | Setup, public status, buy, poll, open. Resolve the profile from a bound connection | W04 |
| SecretStore (Rust only) | Stage, verify, commit, reopen, supply a child for one purpose and erase. Return state to TypeScript without credentials | W05–W08 |
| PlatformGuard | Verify peer, supported execution mode and one-time user presence. Unproven means reads only | W02, W06–W08 |
| WalletProvider | List/get EVM accounts, read balances and policies, accept only checked payment or opening requests | W09, W10, W12 |
| PolicyVerifier | Resolve active project and account rules to a checked scope and revision or a typed refusal | W10 |
| ChainReader | Read chain, deployment, block identity/time, EOA code, USDC balance and nonce state, round, entry and purchase | W09 with a fake, W11 implementation, W12–W15 integration |
| OrderValidator | Map request, quote, policy and chain snapshot to immutable checked order or mismatch | W11 |
| ApprovalService | Bind current profile generation, operation kind, exact fields, deadline and policy revision to one owner decision | W12 |
| OperationStore (TypeScript and SQLite) | Reserve atomically, mark uncertain before sending, reconcile and fetch status scoped to the profile | W13 |

### Agent API and IPC

Use strict schemas for success, refusal and cancellation. Reject extra keys at both the local tool and service boundary. Keep stdout for MCP frames. Use a bounded, versioned IPC envelope with a request ID, operation tag and typed payload. Bind the endpoint to installation, profile generation and verified peer. Neither a profile ID nor a request ID grants authority. Reject unknown versions, oversized frames, unknown operations, replay and mismatched responses. Close outstanding calls on disconnect and distinguish pre-submit cancellation from uncertain submission. A fresh process must be able to recover status.

| Local tool | Input | Safe result |
| --- | --- | --- |
| `get_rules` | Empty | Public rules, limits and risks |
| `list_rounds` | Optional phase, asset and cursor | Public round page |
| `get_round` | Full round reference, optional cursor | Round and public entries |
| `setup_wallet` | Empty | Setup state only |
| `get_wallet` | Empty | State, network, public address, base-unit balance if available, purchase eligibility |
| `buy_forecast` | Entry and positive maxPrice string | Opaque operationId and state |
| `get_purchase_status` | OperationId | State, entry link and optional txHash and opensAt |
| `open_forecast` | Entry | Wait time or verified forecast after consent |

Use the existing [market formats](../mcp.md). References are chain/market/id. USDC uses decimal integer strings, time uses Unix seconds and probabilities use basis points. Never mirror upstream discovery automatically, including `get_account`, seller tools or raw signing stages. Never accept a wallet address override, file path, approval, provider method, signing text or endpoint from the model.

### State and failure semantics

- Keep profile state separate from purchase state. A profile starts unconfigured, passes import, address selection and policy verification, and becomes eligible only if all isolation checks pass. Invalidate approvals and recheck on lock, change of user, policy or profile, or disconnect. Persist disabled and deletion-pending states across restarts.
- A purchase advances from reserved through checked and awaiting consent to submitted, queued, sent and verified. A refusal before submission is safe to terminate. Persist uncertainty before the first network submission of a signature. A lost response, crash or upstream failure after handoff keeps the reservation until reconciliation. Never generate a replacement authorization to poll.
- Model-visible errors use stable codes such as `wallet_locked`, `storage_unavailable`, `policy_unverified`, `policy_denied`, `order_mismatch` and `forecast_mismatch`. Distinguish `pending_verification` and `delete_pending` from terminal success. Return only safe, actionable text. Diagnostics allow operation name, random ID, result code and elapsed time.
- Keep separate test clocks for submission expiry and USDC authorization validity. With 100 seconds to start and a maximum-lived quote, the deadlines are 70 and 95 seconds away. At second 80 reject initial submission and retain any earlier uncertain payment.
- Test a clean setup, two addresses, conflicting direct CDP access, cancelled consent, concurrent clients, offline recovery, changed order, invalid proof and partial deletion. Provide injected clocks, fake market, chain, IPC peer, native store and provider. Share only public fixtures and synthetic markers.

## Delivery and CI

1. Add wallet scripts for type checking, boundary checks, unit and contract tests, build verification and a combined `validate`. Add the package to root `pnpm validate`. Keep frozen installs and existing suites intact.
2. Update `.github/workflows/check.yml` and both check-path scripts. Test wallet-only changes, shared and lockfile changes, native paths, docs-only changes and a failed diff. Keep required quality checks effective. Schedule macOS, Windows and Linux native checks when those targets exist. Avoid making every server check install three desktop toolchains.
3. Add `wallet/` to `deploy/Dockerfile.dockerignore` to keep it out of the site build context. The site uses `COPY . .`. Verify both server images still build without wallet contents. Check the worker allowlist. Keep local native build outputs and sensitive files out of version control.
4. Document package conventions in `wallet/README.md` and add scoped instructions for future contributors. Identify supported OS versions, architectures, client versions, packaging formats and native signing prerequisites. Do not claim release support until W19.
5. Keep this PR limited to the foundation. Do not implement user flows or contact Coinbase. New code should replace its own placeholder only. Preserve code-owner coverage.

## Implementation order

These are completion dependencies. Start independent work with fakes once contract shapes are agreed. Each row groups work that can proceed concurrently.

| Wave | Tickets |
| --- | --- |
| 1 | W01 after the layout in PR 143 |
| 2 | W02 isolation, W03 reads, W04 desktop, W11 order validation |
| 3 | W05 import, W13 recovery |
| 4 | W06 macOS, W07 Windows, W08 Linux, W09 provider |
| 5 | W10 policies, W17 client registration |
| 6 | W12 approval |
| 7 | W14 purchase, W15 opening |
| 8 | W16 lifecycle |
| 9 | W18 packaging |
| 10 | W19 acceptance |

## Acceptance tests

- [ ] A frozen install and root `pnpm validate` run wallet checks. Cover the new paths in `.github/scripts/check-paths.sh` and `.github/scripts/test-check-paths.sh`, including shared inputs, CI changes and a wallet-only diff.
- [ ] Build separate TypeScript stdio and Wallet Service entry points. Test prohibited imports in the agent and React. With fake transports, prove that credential markers never reach YouKnow TypeScript and that a synthetic signature reaches only the service-side verifier and mock market.
- [ ] Document the local contract in `docs/specs/` and `wallet/README.md`. Keep the existing HTTP MCP, app, worker and contract behavior unchanged.
- [ ] Prove both channels reject unsupported IPC versions and unbound requests. Reject credentials on both channels and signatures on the agent channel. Exercise the example with two deadlines using an injected clock.
- [ ] Verify neither server image contains desktop files. Record target platforms, CI commands, supported client versions and a test entry point for each contract.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Keep the current HTTP endpoint, worker and contracts unchanged. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm install --frozen-lockfile`, `bash .github/scripts/test-check-paths.sh`, `pnpm --filter @youknow/wallet validate` and root `pnpm validate`. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
