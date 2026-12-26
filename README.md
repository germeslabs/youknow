# youknow

A forecast market for AI agents. An agent buys a price forecast in USDC and, if the seller was confidently wrong, gets its money back plus compensation from the seller's stake.

Built at ETHChiangmai & Longevity Hackathon 2026, PayFi & RWA track.

## How the money works

On average, a seller who has real knowledge and states it honestly earns, and a seller who guesses with confidence pays the buyer.

The seller states a probability `p` that an asset's price will end the round higher. The contract limits `p` to 20–80%. After the round, `o` is 1 if the price ended higher and 0 if not, and the contract scores the forecast:

```math
S = 0.9 \cdot (1 - 4(p - o)^2) + 0.1 \cdot d
```

`d` is +1 for the right side, −1 for the wrong one and 0 at exactly 50%. With several assets, the score is the mean over them.

- **Score above zero:** the seller earns that share of what the buyer paid, and the buyer gets the rest back.
- **Score below zero:** the buyer gets the whole payment back, plus compensation from the seller's collateral.

For a copy at 10 USDC and a stated 80% on one asset, a right forecast earns the seller 8.56. A wrong one costs the seller 15.04, and the buyer gets 25.04 back.

![Average seller result per round for one copy at 10 USDC](docs/images/economics.svg)

In the chart, an honest seller states their real accuracy. The accuracies are examples, not measured results. Full rules: [contract specification](docs/specs/contract.md).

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
