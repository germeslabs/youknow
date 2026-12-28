# W09 · Connect CDP privately and bind the buyer address

Draft. The reads are implemented and tested against a stand-in for the Coinbase CLI. No real key and no call to Coinbase
has been used, so nothing here is release evidence. See [What is implemented](#what-is-implemented).

**Ready for acceptance after** W05

**Downstream work** W10, W17

## Outcome

Let a user select an existing Base Sepolia EOA and see its balance without signing or creating an order.

**Primary paths** `wallet/src/wallet/providers/coinbase/`, `wallet/desktop/src-tauri/`, `wallet/src/tools/`

## Scope

Build the CDP MCP client in TypeScript under `wallet/src/wallet/providers/coinbase/` in the Wallet Service. It owns the MCP protocol, tool schemas and typed results. Implement the private child transport in the Tauri Rust host. Start from the [CDP MCP](https://docs.cdp.coinbase.com/ai-agents/cdp-for-agents/cdp-mcp) version tested in #122, pin and verify the packaged build. Only Rust launches `cdp mcp` over private stdio with a fresh environment, isolated configuration and history disabled. No shell or runtime package downloads. Use only the API key pair for reads.

## Provider contract

Start compatibility testing with `@coinbase/cdp-cli` 2.0.182. Record the selected artifact, version and allowed request/response schemas. Discover EVM accounts with `cdp_evm_accounts_list` including pagination, confirm the chosen address with `cdp_evm_accounts_get` and read test USDC with `cdp_data_evm_token_balances`. Verify the network and EOA independently through ChainReader. Resolve the selected project on repeated access. Never choose by label or silently replace a missing account.

Rust builds a fresh environment with required platform settings, the API key pair for reads, isolated CDP configuration and history disabled. It retains the pipes, permits only approved operation-specific MCP traffic and handles termination. Do not expose arbitrary CLI arguments, raw stderr or credential bytes to the TypeScript client. For the later signing flow only Rust supplies the Wallet Secret directly to the approved child. Do not inherit URL overrides, debug settings or another login. Refuse unknown CLI shapes and never echo child output. Simulate a hung server, disconnection, invalid JSON and nonzero exit.

Use W05 fakes and the W01 ChainReader fixture for parallel development. Complete the staged binding after successful address checks. Keep spending disabled until W10. W11 supplies the real TypeScript reader and W12 verifies integration before signing. A platform needs its own W02 and W06, W07 or W08 clearance before real credential use. Leave policy evaluation and the signing child to W10 and W12.

## What is implemented

| Part | Where | Does |
| --- | --- | --- |
| MCP client, TypeScript | `wallet/src/wallet/providers/coinbase/` | Speaks MCP, checks the CLI's version and tools, reads all pages, decodes answers. Never sees a credential |
| Process, Rust | `wallet/desktop/crates/coinbase/` | Checks the build, starts the CLI with the API key, passes on only approved messages, ends the process |

The client implements the reads of `WalletProvider`: `listAccounts`, `getAccount`, `usdcBalance` and `readPolicies`. The
meaning of policies is W10. `createSigner` implements `signPayment` and `signOpening` for the coordinator of W12.

**The build.** `@coinbase/cdp-cli` 2.0.182, shipped with the desktop app. `release.json` in the crate has the hash of the npm
archive and of the four files that `cdp mcp` loads. The host compares the files before every start. The installer has to keep
the folder out of reach of other programs.

**The process.** One for each call, also for each page of a list. The CLI deletes the secret of the API key from its
environment at the first call and does not keep it, so a second call in the same process fails. The host ends the process
after the answer. `Cli::open_for_reading` takes the API key from the vault of W05 and needs it only for the
start, so a slow answer cannot block a disconnect. A reading process has no parameter for the Wallet Secret. A session ends after 120
seconds at the latest, an answer after 15.

| Danger | What stops it |
| --- | --- |
| Another CLI profile, a changed address, history | The environment is built from nothing. The settings folder is one that must not exist, `CDP_URL` is fixed, and history and update checks are off |
| A Wallet Secret of another login | The CLI looks for it in the OS keychain under the name of its environment, also with a separate settings folder. The name is random for every start, and Node's permission model forbids the CLI to start the keychain program |
| Files and programs of the owner | `node --permission` with the network and reads of the package folder only |
| The debugger of Node, which another program can open with a signal | `--disable-sigusr1` |
| Another tool, address of a service or argument | The host parses every message and writes it again. It knows five read tools and their exact arguments, and for a signature one exact call: `request.rs` |
| A key in an answer | The host drops an answer that repeats one and ends the CLI. Standard error is not connected to anything |
| Text of Coinbase reaching the model or a log | The client uses only the HTTP status. A report has the operation, a code and the time |

**The exchange.** The client opens a connection with `NativeHost.openCdp({ kind: "read_account", profile })`. The CLI answers
each message with one line and sends nothing unasked. So there is one call, a message in and its answer out. A line above 1 MB,
broken UTF-8, a timeout or an end is a failure, and the session is over. The client learns only that the connection is lost.
Dropping a session kills the CLI. Both sides are tested with `wallet/tests/provider/cdp-requests.json`: the client sends
exactly the approved messages, and the host lets exactly these through. The real list of tools passes the checks of the
channel in `wallet/src/ipc/host/`.

**The host.** `Coinbase` in `src/host.rs` implements the interface `Cdp` of `crates/host`, so it is the Rust end of
`open_cdp`, `cdp_exchange` and `close_cdp`. It gets the store and the owner's decisions as `Keys` and `Consent`. For a
signature it first uses the approval up, then takes the profile from the approved request and borrows the keys. It ends a
CLI when the service closes it or ends, when the approval is withdrawn or late, and in any case after 120 seconds. The
service hears `cancelled` or `consent_expired` then, and `provider_unavailable` for everything that goes wrong in the CLI.

**The answers.** The client requires the exact protocol, server version and arguments of the five tools. Coinbase may add
fields to an answer: they are dropped, except in policies, which go to W10 as they are. A list is read to the last page or
refused, because an owner must not choose from a part. No USDC in a complete list of tokens is a balance of zero.

**One signature.** `Cli::open_for_signing` starts a process with the Wallet Secret for one call. The host takes the call from
the permit of W12, not from the service. The process can make a typed-data or a text signature and nothing else, not even
a read. A call that differs in anything is refused and ends the process, and so does the finished signature: there is no
second try. The host calls `claim` of the permit before the call and `release` before it passes the answer on. The client
sends the call that it has made from the checked order, so the process signs only what both sides have built alike: `wallet/tests/vectors/approvals.json`. Of a refusal of
Coinbase it uses the status and the type `policy_violation`, which is `policy_denied`. Signing stays off: no owner check
exists yet, so no permit does either, and all tests use a stand-in for the CLI.

**The buyer.** `checkBuyer` takes a full address, also when the project has one account. It asks Coinbase for this address
and our own node for the network and the code. A missing account and one with code are separate answers, and another
account is never offered instead. An API key sees only its own project, so finding the address also shows that the
project is the same. The answer of `get_wallet` comes from [`profile.ts`](../../../wallet/src/wallet/service/profile.ts).

### Open

- The desktop app still has `NoCdp`. Whoever puts it together passes the vault of W05 as `Keys`, the desk of W12 as
  `Consent` and the installed paths of Node and the CLI. W18 packages the CLI.
- `createSigner` gets `toTypedData` of `src/security` (W11) from whoever puts the service together.
- The local tool `get_wallet` comes with W05 (#194). The choice of the address in the window waits for the Wallet Service.
- On Linux and macOS a program of the same user can read the environment of a running child, and the API key is there
  while a read runs. **While a signature runs, the Wallet Secret is there too.** Deleting the variable inside the child
  does not help on macOS: the system keeps the first copy. Windows is not measured, so it counts as open too. Signing must
  stay off on all three systems until this is closed on each of them. W02 (#205) found two ways out on Linux: a separate
  system user, or a runtime that users can start but not read. Both need the installer of W18, and the owners have not
  chosen yet. The CLI takes a key only from the environment, a file or the keychain.
- An owner can have a login of the Coinbase CLI of their own. The process of the wallet does not see it, but an agent can
  start that CLI itself and sign. The wallet cannot close this way. W02 looks for such a login before it allows signing.
- A real key is not tested, and no request was sent to Coinbase.

## Acceptance tests

- [ ] Test zero, one and multiple EVM accounts. Require an explicit choice among multiple accounts and bind the full address. Reject accounts with code, an address change or a missing address. Never switch wallets by display name.
- [ ] `get_wallet()` returns a safe state, public address, network, integer base-unit balance and purchase availability. Show the permitted market, limit and distinct address, policy and signature verification states.
- [ ] A stub verifies that no YouKnow TypeScript process receives any credential marker, no read receives the Wallet Secret and no CDP tool appears in agent discovery. Test cancellation, timeout, malformed replies and child exit. No other CLI profile, URL override, history or raw stderr leaks through.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
