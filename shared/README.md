# shared

The `@youknow/shared` package: everything the contracts, site, MCP and worker must agree on.

`src/db/` opens the SQLite database and defines its tables, once for the site and the worker. Import it as
`@youknow/shared/db`, on the server only. The queries stay in `app/` and `worker/`.

`src/abi/` has one file for each version of the market's ABI. After a change in the contract interface, run `forge build` in
`contracts/` and then `pnpm --filter @youknow/shared abi`. CI fails when this is forgotten. If the old version is already
deployed, first raise the number in `scripts/abi.mjs` and add the new file to `src/abi/index.ts`: old rounds still
need the old one.

`src/deployments.json` lists the deployed markets, and `current` is the address of the one that gets new rounds. The contract
deployment adds a row with `chainId`, `market`, `abi` (its version), `deployBlock`, `usdc` and `priceSource`. While the list is empty, the worker
reads nothing.

`court-deployments.json` lists the deployed `CourtMarket` contracts. It is a separate file because the worker treats every row of
`src/deployments.json` as a `YouKnowMarket`.

Planned contents:

- `feeds.json`, `rounds.json`, `sellers.json`: price feeds, round timing, test sellers
- `src/`: envelope hash, signature text, round phases, seller metrics
- `test/`: reference examples as tests

Import it as `@youknow/shared`. Next.js and the worker's bundler compile the TypeScript source directly, so there is no build step.
No keys, pages or database queries here. Do not confuse it with `app/src/shared`, which holds UI primitives.
