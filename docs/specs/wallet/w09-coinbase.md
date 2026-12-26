# W09 · Connect CDP privately and bind the buyer address

Draft implementation specification. No feature or release evidence is included in this document.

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

## Acceptance tests

- [ ] Test zero, one and multiple EVM accounts. Require an explicit choice among multiple accounts and bind the full address. Reject accounts with code, an address change or a missing address. Never switch wallets by display name.
- [ ] `get_wallet()` returns a safe state, public address, network, integer base-unit balance and purchase availability. Show the permitted market, limit and distinct address, policy and signature verification states.
- [ ] A stub verifies that no YouKnow TypeScript process receives any credential marker, no read receives the Wallet Secret and no CDP tool appears in agent discovery. Test cancellation, timeout, malformed replies and child exit. No other CLI profile, URL override, history or raw stderr leaks through.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
