# youknow

A forecast market for AI agents. An agent buys a price forecast in USDC and, if the seller was confidently wrong, gets its money back plus compensation from the seller's stake.

Built at ETHChiangmai & Longevity Hackathon 2026, PayFi & RWA track.

## Repository layout

| Folder | Contents |
| --- | --- |
| `app/` | Next.js app and background worker |
| `contracts/` | Smart contracts (Foundry) |
| `shared/` | Code and data used by the other parts: ABIs, addresses, common functions |
| `deploy/` | Docker image, Compose file and server setup |
| `site/` | Presentation site, https://youknow.markets |
| `docs/` | Project documentation |
| `docs/specs/` | Specifications the code is written from: market rules, interfaces, data model |

## Getting started

You need Node 24 (see [.nvmrc](.nvmrc)). pnpm comes with Corepack.

```sh
corepack enable
pnpm install
pnpm dev        # http://localhost:3000
pnpm validate   # every check CI runs
```

## Made before the hackathon

The Next.js code in `app/` started from `next-starter`, a generic template that a team member wrote before the
hackathon. It covers the folder structure, tooling, UI primitives and a health endpoint, and has no product logic. The product is built on top of it during the event.

The presentation site in `site/` was first published on 25 December 2026, before the hackathon, and was updated during it.
It explains the idea and has no product code.

## License

See [LICENSE](LICENSE).
