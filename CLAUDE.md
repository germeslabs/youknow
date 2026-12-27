# youknow

Instructions for AI agents working in this repository. The project overview and the folder descriptions are in @README.md.

## Language

Everything in this repository is in English: code, comments, documentation, commit messages and pull requests.

## Where things go

- `app/`: the Next.js app.
- `worker/`: the background worker, a separate Node.js application.
- `wallet/`: the local wallet of an agent: a stdio MCP server and a desktop app. Not usable yet.
- `contracts/`: smart contracts, their tests and deployment scripts.
- `shared/`: only what the contracts, the app and the worker must agree on, such as ABIs, deployed addresses, database tables and common functions.
- `deploy/`: server setup and deployment files.
- `site/`: the presentation site at youknow.markets. A merge into `main` that changes it publishes it. See `site/README.md`.
- `docs/specs/`: specifications. Read the relevant one before changing code, and update it in the same pull request when behavior changes.
- `docs/design/`: the prototype of the site and the journey map, described in `docs/specs/site.md`. Large generated HTML files: open them in a browser, do not read them whole.

Remove a folder's `.gitkeep` when you add its first real file.

## Working on the code

- `app/`, `worker/`, `shared/` and `wallet/` are one pnpm workspace. Install and run scripts from the repository root.
- Read `app/AGENTS.md` before changing `app/`: it has the layers and import rules, which a test enforces. Read `worker/AGENTS.md` before changing `worker/`, and `wallet/AGENTS.md` before changing `wallet/`. The three never import each other.
- `shared/` is the package `@youknow/shared`. `app/src/shared/` is something else: UI primitives.
- A pull request from `next` runs only the checks that its files can affect. When a check starts to depend on a new path, add the path
  to `.github/scripts/check-paths.sh` and cover it in `.github/scripts/test-check-paths.sh`.

## Branches and releases

- All work goes into `next`: merge your branch or push to it directly. No pull request, no approval and no CI there.
  Nothing is deployed from it.
- CI does not check `next`, so before you push to it, run the checks of what you changed and fix what fails:
  - `app/`, `worker/`, `shared/`, `wallet/`: `pnpm --filter @youknow/<folder> validate`. After a change in `shared/`, a
    `package.json` or the lockfile: `pnpm validate`.
  - Payments, delivery, claims, the queue, the event reader or a chain adapter: also `test:chain` of that package.
  - `contracts/`: `forge fmt --check`, `forge test` and the `node --test` files in `contracts/README.md`.
  - `wallet/desktop/`: `cargo fmt --all --check`, `cargo clippy` and `cargo test`. The other systems are checked in CI.
- A release is a pull request from `next` into `main`. Open it only when `next` is ready to go out: this starts CI. A
  pull request from any other branch fails the required check `quality`.
- While it is open, push to `next` only what fixes it. Each push starts CI again and removes the approval.
- Merge it with a merge commit, never squash or rebase: `next` lives on, and the run on `main` skips the checks that have
  already passed on the same files. Do not delete `next`.

## Rules

- This repository is public. Never commit private keys, API keys, `.env` files or unrevealed forecasts.
- Changes reach `main` through a pull request approved by a code owner of every changed file, as listed in
  `.github/CODEOWNERS`. @IvanPavlyshyn and @abraxas93 own everything. @KonAnTur can also approve the interface of the
  site, and nothing else: not pages that read data, payments, the MCP, the API or other server code of `app/`, and
  nothing outside `app/`. Nobody approves their own pull request.
- Add a new interface folder to `.github/CODEOWNERS` in the pull request that creates it. `app/AGENTS.md` says what
  interface code may not contain.
