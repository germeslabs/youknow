# shared

The `@youknow/shared` package: everything the contracts, site, MCP and worker must agree on.

`src/db/` opens the SQLite database and defines its tables, once for the site and the worker. Import it as
`@youknow/shared/db`, on the server only. The queries stay in `app/` and `worker/`.

Planned contents:

- `abi/`: the ABI of each contract version, exported from the build, never copied by hand
- `deployments.json`, `feeds.json`, `rounds.json`, `sellers.json`: addresses, price feeds, round timing, test sellers
- `src/`: envelope hash, signature text, round phases, seller metrics
- `test/`: reference examples as tests

Import it as `@youknow/shared`. Next.js and the worker's bundler compile the TypeScript source directly, so there is no build step.
No keys, pages or database queries here. Do not confuse it with `app/src/shared`, which holds UI primitives.
