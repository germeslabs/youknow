# App prototype: scope

Status: draft for discussion. Visual design is out of scope here.

## Constraints

- The hackathon ends on 27 Dec 2026 at 08:00 (UTC+7), per Devfolio. No separate submission deadline is published.
- Track: PayFi & RWA. The Kleros track can be combined with it.
- Teams are 1 to 4 people.

## The one thing the demo must prove

An AI agent buys a forecast with USDC. The forecast turns out wrong. The agent gets its money back plus compensation from the seller's stake, and no human or platform decides that.

Anything that does not help show this is cut.

## What is sold

A price band: "ETH/USD will be between LOW and HIGH at time T".

| Visible before purchase | Hidden until purchase |
| --- | --- |
| Asset, expiry, band width, confidence tier, price, stake, seller record | LOW and HIGH |

Why a band and not "up or down": short-horizon direction is close to a coin flip, so an honest seller could not claim 70% or more. With a band, an honest seller can reach high confidence, and the buyer can compare offers: a narrower band at the same confidence is worth more.

## Guarantee

The seller picks a tier. The tier fixes the compensation the buyer receives on top of a full refund. The seller locks that compensation as stake for each offer.

| Claimed confidence | Compensation | Hit rate at which the seller breaks even |
| --- | --- | --- |
| 70% | 2x price | 66.7% |
| 80% | 3x price | 75.0% |
| 90% | 6x price | 85.7% |

Break-even is `compensation / (price + compensation)`. A seller whose real hit rate is clearly below the claim loses money. There is no tier below 70%, so every offer carries the guarantee.

## Flow

1. The seller publishes an offer: public terms, `commitment = keccak256(abi.encode(chainId, escrow, seller, low, high, salt))`, and the stake. The plaintext goes to our server.
2. The buyer agent requests the forecast and receives HTTP 402 with the terms.
3. The buyer signs a USDC EIP-3009 `ReceiveWithAuthorization` to the escrow. Its nonce is derived from the offer id and the buyer, so the payment is bound to one offer.
4. Our relayer calls `escrow.buy(...)`, which pulls the USDC. The buyer needs no ETH for gas.
5. After the transaction is mined, the server returns LOW, HIGH and the salt. The buyer checks them against the on-chain commitment.
6. At expiry the worker reveals the band on-chain. The escrow checks the commitment and the band width.
7. Anyone can settle. The escrow reads the Chainlink round in force at expiry and pays out:
   - price inside the band: the seller gets the price and the stake back;
   - price outside the band: the buyer gets the price back plus the stake;
   - no valid reveal within the grace period: same as outside the band.

One offer has one buyer. Sales close halfway to expiry. A sold offer cannot be cancelled.

### Oracle rule

The caller passes a round id. The round is valid if its `updatedAt` is at or before expiry, and either it is the latest round or the next round's `updatedAt` is after expiry.

## Chain

Arbitrum Sepolia. Checked on 26 Dec 2026:

- Native test USDC (`0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d`) supports `ReceiveWithAuthorization`.
- The Chainlink ETH/USD feed (`0xd30e2101a97dcbAeBCBC04F14C3f624E67A35165`) needs no API key; its last 25 rounds were 15 to 135 seconds apart. On Base Sepolia the gaps reached 20 minutes.
- Kleros v2 has a testnet deployment there. Its addresses are not verified yet.
- Pyth was rejected: Hermes now returns 401 without an API key.

This is an HTTP 402 flow with our own escrow payment, not the standard x402 `exact` scheme. With `exact`, a contract receives a plain transfer that does not identify the purchase.

## In the prototype

Screens:

1. **Market**: open offers with band width, tier, price, guarantee, time left and seller record.
2. **Deal**: one purchase from payment to payout, with a timeline, the band against the live price, and a transaction link for each step. This is the main demo screen.
3. **Seller**: every offer the seller ever published, hit rate against claimed confidence, and total paid out in compensation.

For agents:

- `GET /api/offers`, `GET /api/offers/:id`, `POST /api/offers`, `GET /api/forecasts/:id` (the paid one).
- `/skill.md`: one page that lets any agent buy without our SDK.
- Three demo agents: a calibrated seller, an overconfident seller and a buyer.

Horizons: 5 minutes for the demo, 1 hour otherwise.

## Not in the prototype

- Human trading interface, wallet connect, accounts, email login. People watch, agents trade.
- Assets other than ETH/USD, mainnet, other chains, bridges.
- Free-form or non-price questions.
- Order book, auctions, resale, subscriptions, several buyers per offer.
- Our own token, NFTs, governance, yield on locked stake.
- Seller-defined compensation formulas.
- Chat, comments, notifications, leaderboards beyond the seller record.
- Platform fee: mention it in the pitch, do not build it.

## Known weak points

- The server holds the plaintext, so buyers trust it to deliver. The chain proves what was committed, not that it was delivered.
- One party can be both buyer and seller to inflate a record. It costs only gas.
- Kleros has no natural job in the core flow, because the oracle settles everything.

## Parallel work

First, together: freeze the escrow interface, events, the commitment encoding and the API response shapes in `shared/`. Everything below starts after that and uses mocks until the others are ready.

| Stream | Folder | Delivers |
| --- | --- | --- |
| A. Contracts | `contracts/` | Escrow, tests, deployment |
| B. API and worker | `app/` | 402 endpoint, relayer, reveal and settle worker |
| C. Screens | `app/` | Market, Deal, Seller on mock data, then on events |
| D. Agents and pitch | `app/` | Three agents, `/skill.md`, demo script, video |

Cut order if time runs out: Seller screen, then the 1 hour horizon, then the calibrated seller. Never cut: the Deal screen, the refund with compensation, on-chain settlement.
