# youknow

Instructions for AI agents working in this repository. The project overview and the folder descriptions are in @README.md.

## Language

Everything in this repository is in English: code, comments, documentation, commit messages and pull requests.

## Where things go

- `app/`: the Next.js app and the background worker.
- `contracts/`: smart contracts, their tests and deployment scripts.
- `shared/`: only what both the contracts and the app must agree on, such as ABIs, deployed addresses and common functions.
- `deploy/`: server setup and deployment files.
- `site/`: the presentation site at youknow.markets. A merge into `main` that changes it publishes it. See `site/README.md`.
- `docs/specs/`: specifications. Read the relevant one before changing code, and update it in the same pull request when behavior changes.

Remove a folder's `.gitkeep` when you add its first real file.

## Working on the code

- `app/` and `shared/` are one pnpm workspace. Install and run scripts from the repository root.
- Read `app/AGENTS.md` before changing `app/`: it has the layers and import rules, which a test enforces.
- `shared/` is the package `@youknow/shared`. `app/src/shared/` is something else: UI primitives.
- Run `pnpm validate` before opening a pull request.

## Rules

- This repository is public. Never commit private keys, API keys, `.env` files or unrevealed forecasts.
- Changes reach `main` through a pull request approved by a code owner.
