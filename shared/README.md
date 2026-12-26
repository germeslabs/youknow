# shared

The `@youknow/shared` package: everything the contracts, site, MCP and worker must agree on. It is empty for now.

Planned contents:

- `abi/`: the ABI of each contract version, exported from the build, never copied by hand
- `deployments.json`, `feeds.json`, `rounds.json`, `sellers.json`: addresses, price feeds, round timing, test sellers
- `src/`: envelope hash, signature text, round phases, seller metrics
- `test/`: reference examples as tests

Import it as `@youknow/shared`. Next.js compiles the TypeScript source directly, so there is no build step.
No keys, pages or database access here. Do not confuse it with `app/src/shared`, which holds UI primitives.
