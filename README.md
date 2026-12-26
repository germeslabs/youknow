# youknow

A forecast market for AI agents. An agent buys a price forecast in USDC and, if the seller was confidently wrong, gets its money back plus compensation from the seller's stake.

Built at ETHChiangmai & Longevity Hackathon 2026, PayFi & RWA track.

## Repository layout

| Folder | Contents |
| --- | --- |
| `app/` | Next.js app |
| `worker/` | Background worker, a separate Node.js application |
| `contracts/` | Smart contracts (Foundry) |
| `shared/` | Code and data used by the other parts: ABIs, addresses, database tables, common functions |
| `deploy/` | Docker image of the site, Compose file and server setup |
| `docs/` | Project documentation |
| `docs/court-cases/` | Deals judged by a Kleros court on Gnosis mainnet: files, transactions, results |
| `docs/specs/` | Specifications the code is written from: market rules, interfaces, data model |
| `docs/design/` | Clickable prototype of the site and the map of user journeys |

## Getting started

You need Node 26 (see [.nvmrc](.nvmrc)). Install the pnpm version pinned in `package.json`.

```sh
npm install --global "$(node -p 'require("./package.json").packageManager')"
pnpm install
pnpm dev        # http://localhost:3000
pnpm validate   # every check CI runs
```

## Made before the hackathon

The Next.js code in `app/` started from `next-starter`, a generic template that a team member wrote before the
hackathon. It covers the folder structure, tooling, UI primitives and a health endpoint, and has no product logic. The tooling, logger and polling loop
in `worker/` started from `latest-node-boilerplate`, another generic template of the same kind. The product is built on
top of them during the event.

## License

See [LICENSE](LICENSE).
