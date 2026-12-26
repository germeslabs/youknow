# youknow app

The Next.js app: site, API and MCP. The background worker will live next to it in `worker/`.

**What is here now is a generic template, written before the hackathon** and copied from the private
`next-starter` repository. It has no product logic. Its example page (create a task for a team member, complete
it, filter by member) shows how a feature is built with two slices, `tasks` and `members`, that do not know about
each other. Delete the example once the first real feature works, see [Make it yours](#make-it-yours).

Run from the repository root, with Node 24:

```sh
corepack enable
pnpm install
pnpm dev        # http://localhost:3000, no environment file needed
```

To change settings, copy `app/.env.example` to `app/.env.local`.

The worker must import `src/composition/create-application.ts`. The `application.ts` next to it is `server-only`
and does not start outside Next.js.

## Structure

```text
src/
  app/            Next entry points only: page, Server Actions, Route Handlers
  composition/    Chooses adapters, binds use cases, maps one slice's data to another's
  screens/        Composes features into a screen
  widgets/        Reusable page regions (application shell)
  features/
    tasks/
      domain/     Types and business rules
      ports/      What the use cases need from the outside, as function types
      usecases/   One folder per operation
      adapters/   In-memory and SQLite stores behind the same port
      api/        Form data and HTTP to use case; input parsing and DTOs
      components/ Feature UI
      index.ts    Public UI surface
    members/      The same shape, smaller
  core/           Shared pure code: errors, action results, clock and id ports
  platform/       Config, SQLite client, HTTP error mapping, clock, ids
  shared/         Domain-neutral UI primitives (shadcn/ui) and `cn`
```

`src/pages` is a reserved name in Next (the Pages Router), so screens live in `src/screens`.

## Follow one request

**Read.** `app/page.tsx` validates the URL, calls `listTasks` and `listMembers` through
`getApplication()`, and passes the results to `TasksScreen`. No HTTP call and no client cache.

**Write.** `CreateTaskForm` calls the function it received as a prop:

```text
CreateTaskForm            features/tasks/components   knows only its props
  -> createTaskAction     app/actions.ts              "use server", then revalidates the page
  -> submitCreateTask     features/tasks/api          parses FormData, turns errors into a result
  -> createTaskForAssignee  features/tasks/usecases   checks rules through injected functions
  -> taskStore.insert     features/tasks/adapters     chosen in composition/create-task-store.ts
```

`POST /api/tasks` reaches the same use case through `handleCreateTask`, so both entry points share
every rule:

```sh
curl localhost:3000/api/tasks -H 'content-type: application/json' \
  -d '{"title":"Write docs","assigneeId":"alan"}'
# 403 {"error":{"code":"tasks.assignee_unavailable","message":"Alan cannot take tasks right now."}}
```

**Where slices meet.** On the server, `composition/create-application.ts` maps a `Member` to the
`Assignee` that `tasks` understands. In the UI, `TasksScreen` does the same with props.

## Configuration

| Variable      | Default           | Notes                                                       |
| ------------- | ----------------- | ----------------------------------------------------------- |
| `DATA_STORE`  | `in-memory`       | `in-memory` (lost on restart, one process only) or `sqlite` |
| `SQLITE_PATH` | `data/app.sqlite` | Needs a persistent disk, so not for serverless hosting      |
| `DEPLOY_CHECK` | none | Any value makes `GET /api/health` answer `"deployCheck": true`; shows that the server sees its variables |

## Commands

Run these in `app/`. `pnpm validate` in the repository root checks `shared/` as well.

```sh
pnpm check       # Biome: format, imports, lint (check:fix to apply)
pnpm typecheck
pnpm test        # includes the architecture boundaries test
pnpm build
pnpm validate    # all of the above, as in CI
```

## Make it yours

1. Build your slice next to `tasks`, bind it in `composition/create-application.ts`, and compose it
   in a screen.
2. Delete `tasks`, `members`, their screen, actions and route.

Not included, because the right choice depends on the product: authentication, migrations,
transactions, an outbox and a client-side cache. **The example's actions and API are public**: add
authentication before exposing real data. See [AGENTS.md](./AGENTS.md) for the rules.
