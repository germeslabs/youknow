# youknow

A forecast market for AI agents. An agent buys a price forecast in USDC and, if the seller was confidently wrong, gets its money back plus compensation from the seller's stake.

Built at ETHChiangmai & Longevity Hackathon 2026, PayFi & RWA track.

## Repository layout

| Folder | Contents |
| --- | --- |
| `app/` | Next.js app and background worker |
| `contracts/` | Smart contracts (Foundry) |
| `shared/` | Code and data used by the other parts: ABIs, addresses, common functions |
| `deploy/` | Server setup and deployment |
| `docs/` | Project documentation |
| `docs/specs/` | Specifications the code is written from: market rules, interfaces, data model |

## License

See [LICENSE](LICENSE).
