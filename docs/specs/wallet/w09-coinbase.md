# W09 · Connect CDP privately and bind the buyer address

Draft. The reads are implemented and tested against a stand-in for the Coinbase CLI. No real key and no call to Coinbase
has been used, so nothing here is release evidence. See [What is implemented](#what-is-implemented).

**Ready for acceptance after** W05

**Downstream work** W10, W17

## Outcome

Let a user select an existing Base Sepolia EOA and see its balance without signing or creating an order.

**Primary paths** `wallet/src/wallet/providers/coinbase/`, `wallet/desktop/src-tauri/`, `wallet/src/tools/`

## Scope

Add the service-only adapter under `wallet/src/wallet/providers/coinbase/`. Start from the [CDP MCP](https://docs.cdp.coinbase.com/ai-agents/cdp-for-agents/cdp-mcp) version tested in #122, pin and verify the packaged build. Launch `cdp mcp` over private stdio with a fresh environment, isolated configuration and history disabled. No shell or runtime package downloads. Use only the API key pair for reads.

## Provider contract

Start compatibility testing with `@coinbase/cdp-cli` 2.0.182. Record the selected artifact, version and allowed request/response schemas. Discover EVM accounts with `cdp_evm_accounts_list` including pagination, confirm the chosen address with `cdp_evm_accounts_get` and read test USDC with `cdp_data_evm_token_balances`. Verify the network and EOA independently through ChainReader. Resolve the selected project on repeated access. Never choose by label or silently replace a missing account.

Create a fresh environment with required platform settings, the read-only key pair, isolated CDP configuration and history disabled. Do not inherit URL overrides, debug settings or another login. Refuse unknown CLI shapes and never echo child output. Simulate a hung server, disconnection, invalid JSON and nonzero exit.

Use W05 fakes for parallel development. A platform needs its own W02 and W06, W07 or W08 clearance before real credential use. Leave policy evaluation and the signing child to W10 and W12.

## What is implemented

The code is in `wallet/src/wallet/providers/coinbase/`, the tests are in `wallet/tests/provider/`. It implements the reads
of `WalletProvider`: `listAccounts`, `getAccount`, `usdcBalance` and `readPolicies`. Signing is W12, the meaning of
policies is W10.

**The build.** `@coinbase/cdp-cli` 2.0.182, shipped with the desktop app. Before every start the client compares SHA-256 of
the four files that `cdp mcp` loads with `release.ts`. The installer has to keep the folder out of reach of other programs.

**The process.** One child for each read, stopped with SIGKILL when the read ends, is cancelled, or an answer takes too long.
There is no shell. Standard error is not connected to anything.

| Danger | What stops it |
| --- | --- |
| Another CLI profile, a changed address, history | The environment is built from nothing. The settings folder is one that must not exist, `CDP_URL` is fixed, and history and update checks are off |
| A Wallet Secret of another login | The CLI looks for it in the OS keychain under the name of its environment, also with a separate settings folder. The name is random for every start, and Node's permission model forbids the child to start the keychain program |
| Files and programs of the owner | `node --permission` with the network and reads of the package folder only |
| Text of Coinbase reaching the model or a log | Only the HTTP status is used. A report has the operation, a code and the time |

**The protocol.** The client requires the exact protocol, server name and version, and the exact arguments of the five read
tools in `tools.ts`. Any other tool cannot be named. An unknown line, a wrong id, broken UTF-8 or a line above 1 MB ends the
child. Coinbase may add fields to an answer: they are dropped, except in policies, which go to W10 as they are.

**Lists** are read to the last page or refused: an owner must not choose from a part. No USDC in a complete list of tokens
is a balance of zero.

**The buyer.** `checkBuyer` takes a full address, also when the project has one account. It asks Coinbase for this address
and our own node for the network and the code. A missing account and one with code are separate answers, and another
account is never offered instead. An API key sees only its own project, so finding the address also shows that the
project is the same. `describeWallet` makes the answer of `get_wallet`.

### Open

- The import of W05: the tests use the fake store of W01.
- The local tool `get_wallet` in `wallet/src/tools/` and the choice of the address in the window: they need the desktop service.
- Errors of Coinbase reach the agent as `internal`, because there is no public code for them yet.
- The process that runs this code. W01 gives the child to the native service. If that is Rust, this code is the reference.
- On Linux a program of the same user can read the environment of a running child, and the API key is there while a read
  runs. W02 has to decide whether that is acceptable.
- A real key, Windows and macOS are not tested. `real-package.test.ts` starts the real CLI without a question to Coinbase,
  and is skipped until the package is a dev dependency.

## Acceptance tests

- [ ] Test zero, one and multiple EVM accounts. Require an explicit choice among multiple accounts and bind the full address. Reject accounts with code, an address change or a missing address. Never switch wallets by display name.
- [ ] `get_wallet()` returns a safe state, public address, network, integer base-unit balance and purchase availability. Show the permitted market, limit and distinct address, policy and signature verification states.
- [ ] A stub verifies that no read receives the Wallet Secret and no CDP tool appears in agent discovery. Test cancellation, timeout, malformed replies and child exit. No other CLI profile, URL override, history or raw stderr leaks through.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
