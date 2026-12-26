# youknow

Instructions for AI agents working in this repository. The project overview and the folder descriptions are in @README.md.

## Language

Everything in this repository is in English: code, comments, documentation, commit messages and pull requests.

## Where things go

- `app/`: the Next.js app.
- `worker/`: the background worker, a separate Node.js application.
- `wallet/`: the local wallet of an agent: a stdio MCP server and a desktop app. Not usable yet.
- `agents/`: test wallets that trade with each other through the public MCP. It uses `shared/` and nothing else of the project.
- `contracts/`: smart contracts, their tests and deployment scripts.
- `shared/`: only what the contracts, the app and the worker must agree on, such as ABIs, deployed addresses, database tables and common functions.
- `deploy/`: server setup and deployment files.
- `site/`: the presentation site at youknow.markets. A merge into `main` that changes it publishes it. See `site/README.md`.
- `docs/specs/`: specifications. Read the relevant one before changing code, and update it in the same pull request when behavior changes.
- `docs/design/`: the prototype of the site and the journey map, described in `docs/specs/site.md`. Large generated HTML files: open them in a browser, do not read them whole.

Remove a folder's `.gitkeep` when you add its first real file.

## Working on the code

- `app/`, `worker/`, `shared/`, `wallet/` and `agents/` are one pnpm workspace. Install and run scripts from the repository root.
- Read `app/AGENTS.md` before changing `app/`: it has the layers and import rules, which a test enforces. Read `worker/AGENTS.md` before changing `worker/`, and `wallet/AGENTS.md` before changing `wallet/`. The three never import each other.
- `shared/` is the package `@youknow/shared`. `app/src/shared/` is something else: UI primitives.
- Run `pnpm validate` before opening a pull request.
- In a stack of pull requests, update the dependent branches before their review or merge, not after every commit to the
  branch below: each update starts the checks of every branch.
- A pull request runs only the checks that its files can affect. When a check starts to depend on a new path, add the path
  to `.github/scripts/check-paths.sh` and cover it in `.github/scripts/test-check-paths.sh`.

## Rules

- This repository is public. Never commit private keys, API keys, `.env` files or unrevealed forecasts.
- Changes reach `main` through a pull request approved by a code owner of every changed file, as listed in
  `.github/CODEOWNERS`. @IvanPavlyshyn and @abraxas93 own everything. @KonAnTur can also approve the interface of the
  site, and nothing else: not pages that read data, payments, the MCP, the API or other server code of `app/`, and
  nothing outside `app/`. Nobody approves their own pull request.
- Add a new interface folder to `.github/CODEOWNERS` in the pull request that creates it. `app/AGENTS.md` says what
  interface code may not contain.
