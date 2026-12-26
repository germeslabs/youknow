# Engineering guide

Feature slices with Clean Architecture inside, composed explicitly. No classes, no DI container.
`src/architecture-boundaries.test.ts` enforces the import rules; its `allowedImports` table is the
source of truth. To change a rule, change the table and this file together.

## Layers

| Layer                 | Owns                                                      | May import                                         |
| --------------------- | --------------------------------------------------------- | -------------------------------------------------- |
| `app`                 | Next files: pages, Server Actions, Route Handlers         | composition, screens, widgets, feature `api`, shared |
| `composition`         | Adapter choice, use-case binding, cross-slice mapping     | feature internals except `api` and UI, platform, core |
| `screens`             | One screen: arranges features, passes data between them   | widgets, feature `index.ts`, shared                |
| `widgets`             | Reusable page regions                                     | feature `index.ts`, shared                         |
| feature `components`  | Feature UI                                                | own domain, core, shared                           |
| feature `api`         | FormData/HTTP to use case, parsing, DTOs                  | own use cases and domain, platform, core           |
| feature `adapters`    | Port implementations                                      | own ports and domain, platform, core               |
| feature `usecases`    | Workflows                                                 | own ports and domain, core                         |
| feature `domain`      | Types and rules                                           | core                                               |
| `platform`            | Config, database client, clock, ids, HTTP mapping         | core                                               |
| `core`                | Feature-agnostic pure code                                | nothing                                            |
| `shared`              | Domain-neutral UI                                         | nothing                                            |

`domain`, `ports`, `usecases` and `core` import no Node built-ins and no packages except
`@youknow/shared` (`pureLayerPackages` in the same test). That package is the repository's `shared/`
folder. Do not confuse it with `src/shared`, which holds UI primitives.

`screens`, `widgets`, `src/shared`, feature `components` and `index.ts`, `app/ui-kit/`, `layout.tsx`, `error.tsx` and
`not-found.tsx` are interface code. Except in `payments` and `mcp`, it has one more approver in `.github/CODEOWNERS`.
It contains no Server Actions and imports no Node built-ins, server packages, `composition`, `platform`, `app/api` or
feature `api`. `public/` has no links except the two to `docs/design/`. The same test catches mistakes here, but it is
not a security boundary: reviewers still look for server code.

## Adding a slice

Follow `features/envelopes/` for a slice that needs application wiring.
The MCP tool `get_rules` reads constants from `@youknow/shared` and needs no wiring.

1. `features/<slice>/` with the folders from the table that it needs.
2. `composition/create-application.ts`: a plain function that binds use cases to the adapters it is given. It does
   not import `server-only`, so tests can use it with fakes.
3. `composition/application.ts`: `server-only`, exports `getApplication()`. The instance is kept on `globalThis`,
   because Next can load a module more than once per process.

Contract reads go through `askChain` from `platform/chain`: a node that does not answer is a 503, never "not found".
Before saying that a round, entry or purchase does not exist, call `CheckNodeKnows`: a node can be behind the worker.
A forecast and its salt are secret until the reveal: no message, log line or test output may contain them.

## Rules

1. Slices never import each other. A slice declares the shape it needs; composition
   maps the other slice's data into it, and screens do the same with props.
2. Use cases take narrow function deps first and input second. Pass `loadRound`, not the whole store.
3. Time and ids are injected (`IClock`, `GenerateIdFn`). Only `platform/config` reads `process.env`.
4. Expected failures are `AppError`s with a stable `<slice>.<reason>` code. Actions return them as
   an `ActionResult`; routes map them to a status. Anything else is a defect: let it throw.
5. Every adapter of a port passes that port's contract test.
6. Parse shape at the boundary with Zod in `api/`; keep business rules in `domain/`.
7. Create a folder when it has a file, and shared code when it has two consumers.

## MCP

Register every tool with `registerTool` from `features/mcp/api/register-tool.ts`, never on the server directly. It hides
unexpected errors from the agent and keeps arguments and results out of the log.

## Next.js

- Files in `app/` stay thin: read the request, call one function, return or render.
- Read on the server through `getApplication()`. Do not fetch your own API from a page.
- Write through Server Actions passed to components as props, so features never import `app`.
  An action is a public endpoint: treat its arguments as untrusted, and check authorization there
  or in the use case once the app has users.
- Add `"use client"` to the smallest component that needs it.
- Keep shareable UI state, such as filters, in the URL.
- A feature's `index.ts` exports UI, types and pure rules of its `domain` only,
  so importing it from a Client Component never pulls in an adapter.
- Screens live in `src/screens` because Next reserves `src/pages`.

## Growing

- A use case that writes more than once needs a transaction port. Announce changes to external
  systems through an outbox.
- Tables are defined once for the site and the worker, in the repository's `shared/src/db`. Add them there, never here.
  `CREATE TABLE IF NOT EXISTS` is enough until the first schema change. Then add migrations.
- Add TanStack Query only for data the browser must poll or refetch by itself.

## Before finishing

Run `pnpm validate`, and `pnpm test:chain` after a change to payments, delivery, claims or a chain adapter.
Test domain and use cases with plain fakes, adapters through the contract, and screens by role and name.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
