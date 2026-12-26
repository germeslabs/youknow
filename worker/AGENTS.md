# Worker guide

A separate Node.js application. It meets the site only in the database and in `shared/`: import nothing from `app/`.
The linter enforces that, and the rules marked with (lint).

## Layers

| Folder | Owns | May import |
| --- | --- | --- |
| `src/main.ts` | The process: settings, signals, exit code | everything |
| `src/composition/` | The list of loops, and running them under the lease | features, platform, `@youknow/shared` |
| `src/features/events/` | Copying contract events into the database, see `docs/specs/worker-events.md` | platform, `@youknow/shared`; other slices never import it |
| `src/features/prices/` | Getting signed Pyth prices of open rounds and storing them | platform, `@youknow/shared`; other slices never import it |
| `src/features/rounds/` | Choosing the next transaction for rounds: opening, settling, revealing, refunds and payouts | platform, `@youknow/shared`; other slices never import it |
| `src/features/transactions/` | The queue of signed transactions of one wallet | platform, `@youknow/shared`; other slices never import it |
| `src/features/payments/` | Which signed payment to submit, and what became of it | platform, `@youknow/shared`; other slices never import it |
| `src/platform/` | Settings, log, problems, node client, loop runner, database queries | `@youknow/shared`, never composition (lint) |

Product code goes into `src/features/<slice>/`, with the same layers inside as in
[`app/AGENTS.md`](../app/AGENTS.md): `domain`, `ports`, `usecases`, `adapters`. Slices meet only in `composition`.

## Rules

1. No classes, no DI container. Pass dependencies as arguments.
2. Only `platform/config` reads `process.env` (lint).
3. Tables are defined in `shared/src/db`, never here. Queries live here.
4. A step finishes within 25 seconds and does not swallow errors: throwing is how a loop learns that it failed. Give
   every network request a timeout. A step can outlive the lease: whatever a second worker must not repeat checks the
   lease in the same database transaction that saves it.
5. Name a variable with a key or token `*_PRIVATE_KEY`, `*_API_KEY` or `*_TOKEN`: `platform/config` then keeps its value
   out of the log. Still never log signed bytes, signatures, salts or unrevealed forecasts.
6. Every package is bundled into `dist/`, so all of them are `devDependencies`.

7. The worker sends only through `features/transactions`. The commands `settle` and `reveal` use the wallet of a person. A saved row that is still `open` is never deleted or skipped.
8. No silent failures: throw, or report a problem through `platform/problems`. Report it again on every step while it
   lasts: one that is not reported for 15 minutes counts as gone. An error text from the node goes through `withoutCallData`, because
   viem puts the whole request into it.
9. The relayer has one queue. Add its actions to the list in `composition/loops.ts`: the order there is the priority.

Run `pnpm validate` before finishing, and `pnpm test:chain` after a change to the queue, the event reader or a chain adapter.
