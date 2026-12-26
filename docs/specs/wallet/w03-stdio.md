# W03 · Expose public market reads over stdio

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W01

**Downstream work** W14, W15, W17

## Outcome

Let a buyer inspect the market from a single local server before connecting a wallet.

**Primary paths** `wallet/src/server/`, `wallet/src/tools/`, `wallet/src/market/`

## Scope

Build the TypeScript stdio target independently from the TypeScript Wallet Service. Share public schemas only. Exercise the three reads on the public module and the final eight-tool registry in W19. Never import privileged market methods, the CDP client or SQLite here. Use local descriptions that refer only to available tools, even if upstream metadata mentions raw payment steps.

Implement `wallet/src/server/`, `src/tools/` and the public client in `src/market/`. Follow [the market protocol](https://github.com/germeslabs/youknow/blob/main/docs/specs/mcp.md) for `get_rules`, `list_rounds` and `get_round`. Use a fixed HTTPS destination, refuse redirects, validate results and translate errors into safe local responses.

## Transport cases

Use the fixed market endpoint `https://app.youknow.markets/api/mcp`. Wrap only `get_rules`, `list_rounds` and `get_round` initially. Preserve the server's pagination and reference formats from `app/src/features/mcp/api/read-rounds.ts` and `fields.ts` without importing app internals. Respect bounded retry guidance for public reads. Keep errors safe in both text and structured content.

Test one successful exchange, two pages, an unknown round, an upstream error frame, a response with unexpected fields, mismatched result formats, redirect, a lost connection and EOF. Simulate a new upstream tool such as `get_account` and assert discovery stays unchanged. W04, W09 and W13–W15 add only their own declared tools.

## Acceptance tests

- [ ] A test client initializes, lists the three public tools and calls them on a fresh machine without the desktop app, Keychain or Coinbase. Verify pagination, round references, USDC strings and both MCP response formats.
- [ ] Test bad arguments, unexpected fields, timeouts, rate limiting, malformed upstream data and redirects. No arbitrary URL, tool forwarding, seller tool, raw `prepare_buy` or `get_forecast` is exposed.
- [ ] Keep stdout for MCP traffic. Closing stdin stops the process cleanly. Public reads remain usable when wallet access is blocked.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.

## Implemented behavior

The shared formats are in `wallet/src/contracts/public/`. How to start the server is in
[`wallet/src/server/README.md`](../../../wallet/src/server/README.md).

1. **One exchange per call.** The client keeps no session with the market. Each call negotiates the protocol version and
   then calls the tool.
2. **Network.** Only POST to the fixed address, no redirects, at most 2 MB per answer and 20 seconds per call, the repeat
   included. An answer that breaks off is a failure.
3. **Answers.** The text and the structured content must hold the same JSON. Fields that the local schema does not know are
   dropped at every level, so a new field on the market neither breaks installed servers nor reaches the agent. A known
   field that is missing or wrong, or an unknown value of an enumeration, makes the whole answer `market_unavailable`.
   This tolerance is only for these three reads: orders and everything else that leads to a signature stay strict.
4. **Errors.** The market's own message never reaches the agent. Its code selects one of our texts. Errors are sent as
   text without structured content, as the market does, because structured content has to match the schema of a success.
5. **Repeats.** A refusal with `retryAfterSeconds` of 5 or less is repeated once. A longer wait goes to the agent.
6. **End.** Closing stdin cancels open calls and the process exits with code 0.

| Market | Local code |
| --- | --- |
| `rounds.unknown_round`, `rounds.unknown_market` | `not_found` |
| `requests.too_many`, HTTP 429 | `rate_limited` |
| `chain.unavailable`, `chain.behind` | `chain_unavailable` |
| Arguments the market refuses, such as an unknown asset | `invalid_request` |
| Everything else, also a redirect, a timeout and a malformed answer | `market_unavailable` |
