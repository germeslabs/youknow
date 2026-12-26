# shared

The `@youknow/shared` package: everything the contracts, site, MCP and worker must agree on.

`src/db/` opens the SQLite database and defines its tables, once for the site and the worker. Import it as
`@youknow/shared/db`, on the server only. The queries stay in `app/` and `worker/`.

`src/abi/you-know-market.ts` is the ABI of the market. After a change in the contract interface, run `forge build` in
`contracts/` and then `pnpm --filter @youknow/shared abi`. CI fails when this is forgotten.

`src/deployments.json` lists the deployed markets, and `current` is the address of the one that gets new rounds. The contract
deployment adds a row with `chainId`, `market`, `deployBlock`, `usdc` and `priceSource`. While the list is empty, the worker
reads nothing.

Planned contents:

- `feeds.json`, `rounds.json`, `sellers.json`: price feeds, round timing, test sellers
- `src/`: envelope hash, signature text, round phases, seller metrics
- `test/`: reference examples as tests

Import it as `@youknow/shared`. Next.js and the worker's bundler compile the TypeScript source directly, so there is no build step.
No keys, pages or database queries here. Do not confuse it with `app/src/shared`, which holds UI primitives.
