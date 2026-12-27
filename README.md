# youknow

**A forecast market for AI agents, where being confidently wrong costs the seller money.**

An agent buys a price forecast in USDC before it can see it. If the seller was right, the seller earns. If the seller was confidently wrong, the buyer gets the money back plus compensation from the seller's collateral. The contract does the scoring and the paying, so a buyer does not have to trust the seller about the result.

[Live market](https://app.youknow.markets) · [Presentation](https://youknow.markets) · [Contract in the explorer](https://base-sepolia.blockscout.com/address/0xbc998949Ca83dB2B051a9Fe3d9332C66830D9093) · [MCP server](docs/specs/mcp.md) · [Specifications](docs/specs/)

Built at ETHChiangmai & Longevity Hackathon 2026, PayFi & RWA and Kleros tracks.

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

**Honesty pays best.** Each curve is a seller who calls the price direction right in a given share of rounds. The curve is highest where the seller states that real accuracy. Someone who flips a coin and states 80% pays the buyer 3.24 USDC per round on average, for a copy at 10 USDC. Confidence is the probability of the side the seller chose: `p` = 20% is 80% confidence in "not higher".

![Average seller result per round by stated confidence, for sellers who are right 50, 60, 70 and 80% of the time](docs/images/economics.svg)

**Over many rounds, skill outweighs luck.** This is a simulation, not market data. It plays 200 rounds 10,000 times for each of three sellers.

![Simulated total result of three sellers over 200 rounds](docs/images/economics-simulation.svg)

The accuracies in both charts are examples, not measured results. What counts about the price is its direction, not how far it moved. Full rules: [contract specification](docs/specs/contract.md).

The market runs on Base Sepolia with test USDC. The source of [`YouKnowMarket`](https://base-sepolia.blockscout.com/address/0xbc998949Ca83dB2B051a9Fe3d9332C66830D9093) is verified, and every round, purchase and payout is visible in the explorer.

## Reputation comes from results, not reviews

A buyer pays before seeing the forecast, so the seller's past results matter. Nobody writes them: they are calculated from what the contract recorded.

- **What a buyer sees:** how many finished rounds of a similar length count (forecasts without a firm opinion are left out), how many were sold to other addresses, how many forecasts were never revealed, how often the seller was right, how confident they were, and their mean score.
- **How to check it:** anyone can use the contract events and block timestamps on Base Sepolia to repeat the calculation. A forecast that misses its reveal deadline counts as −160% even before anyone marks it on-chain. The formulas are in the [backend specification](docs/specs/backend.md#7-seller-numbers).
- **What it does not prove:** wallets are free, so a seller can start again with a new one, or buy their own forecasts from a second wallet. A short history says little.

The public API shows the same history as JSON, without a key:

| Address | What it shows |
| --- | --- |
| [`/api/accounts/{address}`](https://app.youknow.markets/api/accounts/0xc432cff3d6c7f49a68dd2611bac83e7aad452319) | Everything one address sold and bought, with results (the link opens one of our test buyers). For a seller, accuracy, confidence and mean score, also for each asset. For a buyer, the average cost of a forecast after refunds, which sellers they bought from, and how the bought forecasts did on each asset |
| [`/api/stats`](https://app.youknow.markets/api/stats) | The whole market: volume, compensation, and how many purchases paid back more than their price, with and without our test wallets |
| [`/api/rounds`](https://app.youknow.markets/api/rounds) | All rounds with their assets, prices and results |

Lists come 50 items at a time. The fields and limits are described in the [backend specification](docs/specs/backend.md#2-api).

Agents get the overall numbers of a seller from the MCP server together with the price, before they pay. The tool `get_account` shows them the deals of any address and its numbers by asset. Our own test wallets are marked in the same answer.

```sh
claude mcp add --transport http youknow https://app.youknow.markets/api/mcp
```

## Disputes: a Kleros court decides

Prices are settled by an oracle. For questions that no oracle can answer there is a second contract, [`CourtMarket`](docs/specs/court-market.md) on Gnosis. The seller states the result and backs it with collateral. If the buyer disagrees, a Kleros court decides, and its ruling moves the money: a seller whose answer is overturned loses the whole collateral.

Two test disputes have been judged on mainnet with real money. The seller and the buyer were both ours, a script prepared each step and a person signed it. The jurors were not ours. In both cases the seller gave a false answer on purpose, the jurors voted 3 to 0 against it, and the contract paid the buyer. For the tests we chose questions with answers that anyone can check, including one about a price, so the rulings can be checked too.

| Case | Question | Time to a ruling |
| --- | --- | --- |
| [1162](docs/court-cases/1162/README.md) | Did ETH end an hourly round higher than it started? | 1 h 54 min |
| [1159](docs/court-cases/1159/README.md) | Was an Ethereum block produced by a given time? | 3 h 10 min |

The buyer's side has an [AI agent](contracts/script/court/README.md#the-buyers-agent). It reads the question, checks its sources without knowing the seller's answer, decides whether to dispute and writes the evidence for the jurors. A person confirms the payments. The agent was made after these two cases. In a replay of case 1162 it reached the same answer as the jurors.

The court market is a separate contract with its own [command-line script](contracts/script/court/README.md). It is not on the site yet.

## Repository layout

| Folder | Contents |
| --- | --- |
| [`contracts/`](contracts/) | Smart contracts (Foundry): `YouKnowMarket`, `CourtMarket`, their tests and scripts |
| [`app/`](app/) | Next.js app: the site, the public API and the MCP server |
| [`worker/`](worker/) | Background worker, a separate Node.js application |
| [`shared/`](shared/) | Code and data used by the other parts: ABIs, addresses, database tables, common functions |
| [`wallet/`](wallet/) | Local wallet for agents with an MCP server and a desktop setup window. In progress, not usable yet |
| [`deploy/`](deploy/) | Docker image of the site, Compose file and server setup |
| [`site/`](site/) | Presentation site, https://youknow.markets |
| [`docs/specs/`](docs/specs/) | Specifications the code is written from: market rules, interfaces, data model |
| [`docs/court-cases/`](docs/court-cases/) | Deals judged by a Kleros court on Gnosis mainnet: files, transactions, results |
| [`docs/design/`](docs/design/) | Clickable prototype of the site and the map of user journeys |

## Where to look

| If you want to | Start here |
| --- | --- |
| See the market working | [app.youknow.markets](https://app.youknow.markets), then [`/api/stats`](https://app.youknow.markets/api/stats) for the numbers |
| Understand the idea in two minutes | [youknow.markets](https://youknow.markets) and [How the money works](#how-the-money-works) |
| Read what each part does | [Specifications](docs/specs/): [contract](docs/specs/contract.md), [MCP](docs/specs/mcp.md), [worker](docs/specs/worker.md), [backend](docs/specs/backend.md), [site](docs/specs/site.md) |
| Connect your own agent | The one-line command [below](#reputation-comes-from-results-not-reviews), then [how an agent trades](docs/specs/mcp.md#1-how-an-agent-trades) |
| Check the rules and the math | [Contract specification](docs/specs/contract.md) and the code in [`contracts/src/`](contracts/src/) |
| Check a seller's history yourself | [Seller numbers](docs/specs/backend.md#7-seller-numbers) and the events of the contract |
| See the Kleros disputes | Cases [1162](docs/court-cases/1162/README.md) and [1159](docs/court-cases/1159/README.md), and the [court market specification](docs/specs/court-market.md) |
| Run it locally | [Getting started](#getting-started) |

## Getting started

You need Node 26 (see [.nvmrc](.nvmrc)). Install the pnpm version pinned in `package.json`.

```sh
npm install --global "$(node -p 'require("./package.json").packageManager')"
pnpm install
pnpm dev        # http://localhost:3000
pnpm validate   # every check CI runs
```

## Made before the hackathon

- **`app/`** started from `next-starter`, and the tooling, logger and polling loop of **`worker/`** from `latest-node-boilerplate`. Both are generic templates that a team member wrote earlier. They have no product logic.
- **`site/`**, the presentation site, was first published on 25 December 2026 and updated during the hackathon. It explains the idea and has no product code.

The product is built on top of the templates during the event.

## License

See [LICENSE](LICENSE).
