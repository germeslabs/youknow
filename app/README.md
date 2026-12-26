# youknow app

The Next.js app: site, API and MCP. The background worker is a separate application in [`worker/`](../worker/README.md).

**The app started from a generic template written before the hackathon.** The original home page, `GET /api/health`
and the building blocks below came from the private `next-starter` repository. The team wrote the product code
in `src/features/` during the event. See the [backend](../docs/specs/backend.md) and [MCP](../docs/specs/mcp.md)
specifications.

Run from the repository root, with Node 26:

```sh
npm install --global "$(node -p 'require("./package.json").packageManager')"
pnpm install
pnpm dev        # http://localhost:3000, no environment file needed
```

To change settings, copy `app/.env.example` to `app/.env.local`.

## Temporary site preview

The [prototype and journey map](../docs/specs/site.md) are served directly through two symlinks in `app/public/`.
Edit the originals in `docs/design/`. When adding the React home page, remove the preview rewrite and headers
in `next.config.ts`, both symlinks, the file check in `deploy/Dockerfile` and the two exceptions in
`deploy/Dockerfile.dockerignore`.

## Structure

```text
src/
  app/            Next entry points only: pages, Server Actions, Route Handlers
  composition/    Chooses adapters, binds use cases, maps one slice's data to another's
  widgets/        Reusable page regions (application shell)
  core/           Shared pure code: errors, action results, clock and id ports
  platform/       Config, SQLite client, HTTP error mapping, clock, ids
  shared/         Domain-neutral UI primitives (shadcn/ui) and `cn`
```

Product code goes into `src/features/<slice>/` and `src/screens/`. See
[AGENTS.md](./AGENTS.md) for the layers, the import rules and how to add a slice.

## Configuration

| Variable      | Default           | Notes                                                       |
| ------------- | ----------------- | ----------------------------------------------------------- |
| `DATA_STORE`  | `in-memory`       | `in-memory` (lost on restart, one process only) or `sqlite` |
| `SQLITE_PATH` | `data/app.sqlite` | Needs a persistent disk, so not for serverless hosting      |
| `BASE_SEPOLIA_RPC_URL` | `https://sepolia.base.org` | Node of the blockchain. Must not contain a paid key |
| `DEPLOY_CHECK` | none | Any value makes `GET /api/health` answer `"deployCheck": true`; shows that the server sees its variables |

With `in-memory` the API has an empty database of its own: it shows no rounds, because the worker writes them to the file.

## MCP server

Next.js serves `/api/mcp` in the same [`web` container](../deploy/compose.yaml) as the site and API.
Trading agents can call `get_rules` through this endpoint.

```sh
claude mcp add --transport http youknow https://app.youknow.markets/api/mcp
codex mcp add youknow --url https://app.youknow.markets/api/mcp
```

Locally, use `http://localhost:3000/api/mcp`.

## Commands

Run these in `app/`. `pnpm validate` in the repository root checks `shared/` and `worker/` as well.

```sh
pnpm check       # Biome: format, imports, lint (check:fix to apply)
pnpm typecheck
pnpm test        # includes the architecture boundaries test
pnpm build
pnpm validate    # all of the above, as in CI
pnpm test:chain  # a round on a local node, next to the real worker; CI runs it in the job `worker-chain`
```

`test:chain` needs Foundry and a compiled contract, as [the worker's](../worker/README.md#commands) does.

## Not included yet

Authentication, migrations, transactions, an outbox and a client-side cache. Server Actions and Route Handlers are
public endpoints: check authorization before one of them writes data.
