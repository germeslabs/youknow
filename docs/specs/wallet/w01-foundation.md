# W01 · Define package boundaries, contracts and CI

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** [Layout PR 143](https://github.com/germeslabs/youknow/pull/143)

**Downstream work** W02, W03, W04, W11

## Outcome

Make the package reserved in #143 independently testable. Specify what the local agent, desktop service and market may exchange before adding any signing capability.

**Primary paths** `wallet/package.json`, `wallet/README.md`, `wallet/src/ipc/`, `wallet/tests/`, `package.json`, `.github/`, `deploy/Dockerfile.dockerignore`

## Scope

Keep the private pnpm package, Node 26 and ESM. Document the eight local tools, strict request and result schemas, error codes, state transitions and which process owns each directory. Keep privileged operations in the desktop service even when their source lives under `wallet/src/`. Prevent imports from the agent or React into privileged modules. Use `@youknow/shared` for public market definitions or generate compatibility fixtures from it.

## Process ownership

Use a single package with separate build targets. The proposed split keeps the TypeScript stdio server in Node 26, the React view in Tauri 2 and the trusted service under `wallet/desktop/src-tauri/`. Keep provider types, policy models and test vectors in the layout of [PR 143](https://github.com/germeslabs/youknow/pull/143). Native code owns sensitive execution. If a privileged helper is needed, add it to the W02 isolation assessment before enabling it.

| Component | Owns | Must never receive |
| --- | --- | --- |
| Agent stdio process | MCP lifecycle, strict tool arguments, three public reads, typed IPC client | Credential files, secrets, payment signatures, arbitrary CDP calls |
| Local webview | Display state, start setup and request a native prompt | File contents, approval capability, shell or unrestricted file access |
| Native service | Profile binding, OS store, authorization, journal, private market calls, trusted chain reads and CDP child lifecycle | Model-selected endpoints, signing payloads or commands |
| CDP child | A bounded account read or one approved signature | Agent requests, parent environment, unrelated profiles |
| Existing HTTP market | Public reads, order preparation, signed submission and forecast delivery | CDP credentials or local authorization tokens |

Use explicit entry points and dependency rules for each target. Check transitive imports, re-exports, generated bindings and built bundles. Include a negative fixture that incorrectly pulls a privileged module into each untrusted target and prove the check catches it. No direct imports from `app/` or `worker/`. Prefer stable exports of `@youknow/shared` for deployment data, ABI, nonce tags, opening messages and forecast hashes. Where the service uses Rust, compare against deterministic vectors generated from the same public inputs.

## Version 1 contracts to freeze

Define these as testable interfaces with deterministic fakes. Leave network, credential and signing implementations to their owners. Exact language-level names may follow repository conventions.

| Interface | Contract | First consumer |
| --- | --- | --- |
| MarketClient | Public rules and rounds, separate service-only prepare/submit and challenge/open methods. Fix endpoint and refuse redirects | W03, W14, W15 |
| WalletService | Setup, public status, buy, poll, open. Resolve the profile from a bound connection | W04 |
| SecretStore | Stage, verify, commit, reopen, read for one purpose and erase. No general export | W05–W08 |
| PlatformGuard | Verify peer, supported execution mode and one-time user presence. Unproven means reads only | W02, W06–W08 |
| WalletProvider | List/get EVM accounts, read balances and policies, accept only checked payment or opening requests | W09, W10, W12 |
| PolicyVerifier | Resolve active project and account rules to a checked scope and revision or a typed refusal | W10 |
| ChainReader | Read chain, deployment, block identity/time, EOA code, USDC balance and nonce state, round, entry and purchase | W11, W13–W15 |
| OrderValidator | Map request, quote, policy and chain snapshot to immutable checked order or mismatch | W11 |
| ApprovalService | Bind current profile generation, operation kind, exact fields, deadline and policy revision to one owner decision | W12 |
| OperationStore | Reserve atomically, mark uncertain before sending, reconcile and fetch status scoped to the profile | W13 |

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
- A purchase advances from reserved through checked and awaiting consent to submitted, queued, sent and verified. A refusal before submission is safe to terminate. Persist uncertainty before handing off any signature. A lost response, crash or upstream failure after handoff keeps the reservation until reconciliation. Never generate a replacement authorization to poll.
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
- [ ] An import boundary test rejects a privileged dependency in the agent or webview. A synthetic fixture can run without Coinbase, credentials or a funded wallet.
- [ ] Document the local contract in `docs/specs/` and `wallet/README.md`. Keep the existing HTTP MCP, app, worker and contract behavior unchanged.
- [ ] Prove the service contract rejects unsupported IPC versions, unbound requests and secret-bearing responses. Exercise the example with two deadlines using an injected clock.
- [ ] Verify neither server image contains desktop files. Record target platforms, CI commands, supported client versions and a test entry point for each contract.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Keep the current HTTP endpoint, worker and contracts unchanged. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm install --frozen-lockfile`, `bash .github/scripts/test-check-paths.sh`, `pnpm --filter @youknow/wallet validate` and root `pnpm validate`. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
