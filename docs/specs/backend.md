# Backend

Status: draft for review. Alex accepted the main choices on 26 December. Items marked *proposed* are starting values and
details that were added later and wait for approval.

The backend is the server side of the Next.js app in `app/`. It accepts forecasts and signed payments, shows rounds and
entries, and gives buyers the forecasts they paid for. It holds no private key and never sends a transaction: it writes
to SQLite, and the worker does the rest. Contract names are in [contract.md](contract.md), the life of a payment after
`queued` is in [worker.md](worker.md#5-signed-payments), hosting is in [deployment.md](deployment.md).

Out of scope: MCP tools, pages, history and the full rating (second step), the court market. The backend prepares no
transactions for the direct path of the contract (`commitForecast`, `buyForecast`). A seller who uses it still submits
the forecast here first, otherwise nobody can buy the entry through us and the worker cannot reveal it.

## 1. Where facts come from

| Fact | Source |
| --- | --- |
| Everything shown about rounds and entries: status, prices, copies sold, transaction hashes | `events` in the database, up to about 10 seconds late |
| Every check before money is taken or a forecast is given, amounts to claim | Contract reads |
| Current time | Time of the latest block, never the server clock |
| Probabilities shown to everyone | `ForecastRevealed` only, never `envelopes` |

1. A node error or timeout is answered with 503 `chain.unavailable`. It never becomes "not found" or "no purchase".
2. A node can be behind. If the contract does not know a round, entry or purchase that `events` has, the answer is 503
   `chain.behind`, and the caller may repeat the same request.
3. Answers with rounds and entries report the earliest `asOf` across all markets we serve, or null if any market has
   yet to finish its first read. Even a single entry includes seller history from all those markets. Each market's own
   progress determines whether a missing reveal counts against the seller.
4. Reading a round needs only the time of the latest block from the node, kept for 2 seconds. Many readers then do not use
   up the limits of the public node.
5. An old deployment works like the current one, with its own ABI version. With no deployments, lists are empty.

## 2. API

Pages, API and MCP call the same use cases directly, not over HTTP.

- `{round}` is `{chainId}/{market}/{roundId}`, `{entry}` is `{chainId}/{market}/{entryId}`. A market that is not in
  `shared/src/deployments.json` gives 404.
- Money (USDC base units), scores, oracle prices and ids are decimal strings. Probabilities (basis points), counts and
  times (Unix seconds) are integers. Addresses and hashes are returned in lowercase.
- Lists: 50 items, newest first, `{ "items": [], "nextCursor": null, "asOf": null, "now": null }`. `now` is the block time that the phases were
  computed with; it is null only when no market is served. A single round has it too. The next page comes with `?cursor=`.
  A page can be shorter, even empty: one request reads at most 1,000 stored rounds. The list ends when `nextCursor` is
  null. Rounds in `open` and `live` are found by their end, without reading the past ones.
- Errors: `{ "error": { "code": "<slice>.<reason>", "message": "..." } }`.
- A body needs `Content-Type: application/json`, otherwise 415 `requests.not_json_type`. A `POST` whose `Origin` is another
  site gets 403 `requests.other_site`; agents send no `Origin` and pass. So a page of another site cannot fill a round with
  forecasts from the browsers of its visitors. It does not stop a script that posts directly.

| Address | Input | Answer |
| --- | --- | --- |
| `GET /api/rounds` | `phase` (comma-separated), `asset` (symbol), `cursor` | List of Round |
| `GET /api/rounds/{round}` | `cursor` | Round and its `entries`, 50 at a time, with `nextCursor` |
| `GET /api/entries/{entry}` | | Entry |
| `GET /api/rounds/{round}/trades` | `cursor` | List of Trade |
| `GET /api/accounts/{address}` | `cursor` | Account and its `deals`, 50 at a time, with `nextCursor` |
| `GET /api/stats` | | Stats |
| `POST /api/envelopes` | Envelope | `{ "commitHash" }` |
| `POST /api/x402/rounds/{round}/entries` | `commitHash`, `price`, `collateral`, header `PAYMENT-SIGNATURE` | Payment |
| `POST /api/x402/entries/{entry}/purchase` | Header `PAYMENT-SIGNATURE` | Payment |
| `GET /api/payments/{paymentId}` | | Payment |
| `POST /api/entries/{entry}/open` | `buyer`, `expiresAt`, `signature` | Envelope |
| `GET /api/accounts/{address}/claims` | | List of Claim |
| `GET /api/health` | | See [worker.md](worker.md#10-health-and-problems). `eventsBehindSeconds` is null while a served market was never read completely |

**Why these three.** Without the round address a buyer cannot see what is for sale. Without the payment address an agent
that got 202 cannot learn the result. The claims are what
`prepare_claim` in MCP shows. Their function belongs to the first full cycle, the route itself to the second step.

**Objects**

- **Round:** `chainId`, `market`, `roundId`, `kind`, `phase`, `start`, `end`, `revealDeadline`, `voidAfter`,
  `benchmark`, `assets` (`feedId`, `symbol`, `expo`, `startPrice`, `endPrice`, `up`), `entryCount`, `purchaseCount`,
  `openedTx`, `settledTx`. Unknown values are null.
- **Entry:** `chainId`, `market`, `roundId`, `entryId`, `seller`, `commitHash`, `price`, `collateral`,
  `sold`, `maxCopies`, `envelopeReady`, `state`, `probs`, `score`, `committedTx`. `probs` is null until the reveal, then
  clipped to 2000-8000. `sellerStats` and `testWallet` are in [section 7](#7-seller-numbers).
- **Trade:** `kind`, `entryId`, `account`, `testWallet`, `amount`, `time`, `txHash`. `kind` says what `amount` is: the
  deposit of the seller in a `sale`, the price in a `purchase`, what was paid out in a `refund` to the buyer or a `payout` to
  the seller, with the deposit. `asOf` of this list is about the market of the round only, and the whole answer comes
  from one state of the database.
- **Account:** `address`, `testWallet`, `totals`, `boughtFrom`, `boughtStats`, `deals`, and `sellerStats`: a list with one element for
  each `kind` of rounds that has a history ([section 7](#7-seller-numbers)). An address that never traded has empty lists, not 404.
  - **Deal:** `side` (`sold` or `bought`), `time`, `txHash`, `result`, `paidTx`, `round` and `entry`. The entry has the `testWallet` of its
    seller, but no `sellerStats`: they come with `GET /api/entries/{entry}`. `result` is what
    came back minus what went in. It is null until the money is paid. Only an entry marked as unrevealed has its final
    `result` before the payout. If the loss on the sold copies takes the whole deposit, nothing is
    left to pay out and `paidTx` can stay null. A deposit above the smallest one can leave a payout even when all copies
    were sold: at a price of 1 USDC and a deposit of 2 USDC one copy is for sale, and 0.4 USDC comes back.
    So `result` says how a deal ended, and `paidTx` whether money was sent.
  - The totals, `boughtFrom`, `boughtStats`, deals, `sellerStats` and `asOf` of one answer come from one state of the database.
  - **`totals.seller`:** `entries`, `copiesSold`, `closedEntries`, `result`.
  - **`totals.buyer`:** `purchases`, `spent`, `closedPurchases`, `compensatedPurchases`, `refunded`, `compensation`, `result`,
    `averageCost`, `sellers`. `compensation` is the part of the refunds above the price, and `compensatedPurchases` counts
    the purchases that got one. Both `result` fields add up only closed deals, but `spent` has all purchases: do not
    subtract one from the other while deals are open. `averageCost` is what a closed purchase cost after the refund:
    `-result / closedPurchases` without the fraction, null while nothing is closed. It is negative when the buyer got back
    more than they paid. A purchase of a voided round is closed at a cost of 0. `sellers` is how many the account bought from.
  - **`boughtFrom`:** one element for each seller the account bought from, over all markets, with the most purchases first
    and at most 50: `seller`, `testWallet` and the fields of `totals.buyer` without `sellers`. It is the same on every
    page of the deals. A seller who bought their own forecast is in their own list.
    If the worker missed the event of an entry, its seller is unknown: the purchase counts in `totals.buyer`, but not in
    `boughtFrom` and `sellers`. A page of the deals that reaches this purchase still fails.
  - **`boughtStats`:** how the forecasts that the account bought did, by asset: `kind` and `assets`, which are described in
    [section 7](#7-seller-numbers). They come from the 200 newest purchases of each market with the same rules as for a seller,
    so they can cover less than the totals. Purchases whose entry or round we do not have are left out. A forecast is sold
    for all assets of its round together, so there is no price, volume or result by asset.
  - A buyer earns when a forecast was wrong, so these numbers say what forecasts cost, not how good the buyer is.
- **Stats:** `asOf`, `rounds`, `settledRounds`, and two groups with the same numbers: `entries`, `sellers`, `purchases`, `buyers`, `volume`
  (the prices of all purchases, before refunds and with voided rounds), `closedPurchases`, `compensatedPurchases`,
  `averageCost` and `compensation`, which mean the same as for a buyer. `all` counts everything,
  `withoutTestWallets` leaves out entries of our test wallets and purchases where one of them is on either side. A page
  must not show `all` without saying that it has our own trades. The numbers are counted at most every 10 seconds.
- **Envelope:** `chainId`, `market`, `roundId`, `seller`, `probs`, `salt`.
- **Payment:** `paymentId`, `kind` (`commit` or `buy`), `state`, `entryId`, `txHash`, `reason`. Never the signature.
- **Claim:** `kind` (`refund` or `payout`), `chainId`, `market`, `roundId`, `entryId`, `ready`, `amount`, `claimed`,
  `txHash`. `claimed` comes from the contract as well as from the events. Until the event of the payout is read, `amount`
  and `txHash` of a paid claim are null.

`kind` comes from the length of the round: up to 30 minutes is `demo`, up to 12 hours `hour`, up to 3 days `day`, up to
14 days `week`, longer `month` (*proposed*).

| Phase | Condition |
| --- | --- |
| `open` | `Open`, `now < start` |
| `live` | `Open`, `start <= now < end` |
| `awaiting` | `Open`, `now >= end` |
| `reveal` | `Settled`, before the reveal deadline |
| `closed` | `Settled`, from the reveal deadline |
| `voided` | `Voided` |

An entry is `sealed`, `revealed`, `unrevealed` or `voided`. In a `closed` round an entry without a score is already
`unrevealed` with −160%, even if `markUnrevealed` has not been called yet. If nobody has marked it and our data of its
market is not complete up to the reveal deadline, it stays `sealed` without a score: the reveal can be in the chain already.

## 3. Accepting a forecast

1. The seller submits the envelope before the commit. The server computes the hash itself.
2. It is rejected when the round is unknown, the number of probabilities differs from the number of assets, or a value
   is not a `uint16`. A probability outside 2000-8000 is accepted, because the contract clips it.
3. The same envelope again gives the same answer and changes nothing. A stored envelope is never changed or deleted.
4. After the round start, only an envelope whose hash, round and seller match an entry in the contract is accepted.
5. The round limit is 1,000 stored envelopes (*proposed*). Once full, the round accepts only forecasts of existing
   entries. Other new submissions get 429 `envelopes.round_full`. Committing a forecast does not reduce this total.
6. Each client network can have up to 100 envelopes without a matching entry per chain, market and round (*proposed*).
   `POST /api/envelopes` and MCP `prepare_commit` share this limit. Further new envelopes without an entry get 429
   `envelopes.too_many_unused`. A repeat with the same salt uses no extra place, even from another address.
7. For an agent that sends no salt through MCP, the server creates 32 random bytes and returns them. Every such call
   makes a new envelope with a new salt. It never returns or mentions an earlier one: otherwise a stranger could find
   somebody's forecast by trying values.

**An envelope belongs to an entry** only if deployment, `commitHash`, `roundId` and `seller` all match. The contract
accepts a copied hash, so matching by hash alone would let a stranger read a forecast early. `envelopeReady` and `open`
use the same check.

**How places become available.** At the IP limit, the server checks the new forecast against the contract. A matching
entry is always accepted. Otherwise the server checks the sellers of the pending envelopes and frees only places with
a matching entry. Requests from that network share this check for the same round and latest block timestamp. A failed
check can be retried. A signed order or a queued payment alone frees nothing.

The IP limit uses the same client network as the minute limit in [section 6](#6-repeats-and-limits). People behind one
router can share all 100 places. Only the single `web` process keeps the network, seller and hash together in memory.
It drops counts for started rounds when it next checks a submission on that chain. A restart loses the counts, and
a chain reorganization does not restore places already released. Neither limit deletes stored forecasts. The database
never receives the client IP.

## 4. Accepting a payment

x402 version 2, scheme `exact`, network `eip155:84532`. The payee is the market, the asset is USDC, the amount is the
collateral for an entry and the price for a purchase.

Checks, in this order. Nothing is stored until all pass:

1. The body and the ids are well formed. Price and collateral pass the rules of the contract.
   The price of an entry is at least 0.01 USDC, otherwise 400 `payments.bad_price`. The contract has no such limit: at a
   few base units its rounding takes away what a good forecast earns. Entries made directly in the contract are still
   shown and sold.
2. Without a payment header: checks 7 to 9 that need no signature, so that nobody signs for nothing, then 402 with the
   requirements. `maxTimeoutSeconds` is at most 300 and ends 5 seconds before the round start (*proposed*).
3. The signature is valid for the signer, this market, this amount and these times. Smart wallets are checked through
   the node. The nonce follows the rule of the contract, otherwise 402 `payments.wrong_nonce`: for an entry it is
   exactly `commitNonceOf` of this order, for a purchase it does not start with `COMMIT_NONCE_TAG`.
4. The same authorization is already stored: return that payment, also after the round start. With another order: 409
   `payments.signature_used`. A purchase signed again with the same nonce for another price: 409
   `payments.order_in_progress`, or a new payment when the earlier one has failed.
5. The participant already has this entry or purchase in the contract: 200 with `state` `done`, nothing is charged.
   An entry with another hash: 409 `payments.already_committed`. The node does not know it, but `events` has it: 503
   `chain.behind`.
6. The participant has a `queued` or `sent` payment for the same round (entry) or entry (purchase): return it and do not
   store the new one. For another forecast or another price: 409 `payments.order_in_progress`.
7. Payments are accepted now: 503 `payments.paused` when the row `payments_ready` in `worker_status` is missing or older
   than a minute. The worker renews it only when it could send a payment: it has keys and gas, and no stuck transaction.
8. At least 60 seconds are left before the start for an entry, 30 for a purchase. `validBefore` has not passed and
   is not later than the start. USDC has not used the authorization, and the signer has enough USDC.
9. For an entry: the matching envelope is stored. For a purchase: copies are left and `envelopeReady` is true. Otherwise
   the buyer would pay for a forecast that nobody can deliver.

Then the row is added to `payments` as `queued`. Checks 4 and 6 are repeated in the same `BEGIN IMMEDIATE` transaction,
so two requests at once cannot store two payments for one order.

The nonce of an entry depends only on the order, so a seller who signs the same entry again signs the same nonce with a
later `validBefore`. While the earlier payment has not failed, it is returned. After a failure the new signature makes a
new row, if USDC has not used the nonce. The old row does not change. If USDC has used it, the seller commits again with
a new salt.

**The nonce of an entry over HTTP.** An ordinary x402 client signs a random nonce, so it can buy copies but not pay for
an entry. A seller's client computes the nonce itself from the order it sends, with the formula in
[contract.md](contract.md), section 9. The 402 answer has our result in `accepts[0].extra.commitNonce`, only to
compare: a nonce taken unchecked from a server protects nothing. The answer says so in its message and in the resource
description. `shared/` has the function `commitNonce`.

**The nonce of a purchase.** The buyer's client chooses it itself, as an ordinary x402 client does. If it gets a ready
nonce from a server, also from ours, it refuses before signing one that starts with `COMMIT_NONCE_TAG`. Our check 3
cannot replace this: the rule protects the buyer from the server too.

| Answer | When |
| --- | --- |
| 200 | `done` |
| 202 | Not finished within 20 seconds. The agent asks `GET /api/payments/{paymentId}` |
| 402 | No payment, a wrong one, or `failed`; the reason is in the body |
| 409 | Too late, sold out, no forecast on the server, or another order in progress |
| 503 | The node does not answer or payments are paused. Nothing was stored |

`web` never changes a stored payment. If the agent disconnects, the payment goes on, and the same request returns it.
The signature of a seller is good for one entry only. The signature of a buyer does not name the entry yet: the buyer
trusts us.

**Prepared orders.** MCP prepares an order in one call and gets only its id and the signature in the next (accepted by
Alex), so the model does not copy long fields. The table is *proposed*. `web` stores it in the table `orders`: `id`
(random), `chain_id`, `market`, `kind`, `round_id`, `entry_id`, `wallet`, `amount`, `price`, `commit_hash`,
`seller`, `valid_after`, `valid_before`, `nonce`, `created_at`.

- It holds no probabilities, no salt and no signature. It reserves nothing: copies can sell out before it is signed.
- The signature must belong to `wallet` and to exactly the stored values. Then the checks above apply without change.
- For a purchase, the round, the seller, `commit_hash` and the price are what the buyer was shown. After a chain
  reorganization the same entry id can belong to another forecast: then nothing is taken, the answer is 409
  `payments.order_changed`, and the agent has to look at the entry and prepare a new order. The same fields go into
  `payments`, and the worker compares them again before it sends.
- After the broadcast nothing can be compared. The contract gets only the entry id, so a reorganization between the
  worker's check and the block can still give the buyer another forecast at the same price. Only a contract that takes
  the forecast hash with a purchase can close this.
- The nonce is fixed when the order is prepared: random for a purchase, `commitNonce` for an entry. So signing the same
  order twice is still one payment. A seller checks the commit hash and the nonce before signing, a buyer
  checks that the nonce does not start with `COMMIT_NONCE_TAG`.
- A repeat of the order id and the signature returns the existing payment, also after `valid_before` and when the entry
  has changed or the node does not know it. Without one the order is refused after `valid_before` and has to be prepared
  again. An entry then gets a new envelope too.
- Preparing runs checks 7 to 9, so a paused market refuses before anybody signs.
- The HTTP path does not need it: there the client chooses or computes the nonce. A payment is for the forecast that the entry
  has when the payment arrives, a moment after the 402.
- The 402 answer warns, in its message and in the resource description, not to pay from a wallet whose signature
  expires: the contract could not return an intercepted payment, see [contract.md](contract.md).

## 5. Delivering a forecast

The buyer signs this text with `personal_sign`: `\n` between lines, none at the end, lowercase addresses, `expiresAt`
not in the past and at most 300 seconds after the latest block. The block can be a little behind the clock of the
client, so sign for 240 seconds or less.

```text
youknow open
chainId: 84532
market: 0x2222222222222222222222222222222222222222
entryId: 1
buyer: 0x7e5f4552091a69125d5dfcb7b8c2659029395bdf
expiresAt: 1798268700
```

| Check, in order | Refusal |
| --- | --- |
| The market has the entry | 404 |
| The signature belongs to `buyer` and has not expired | 401 |
| `purchaseOf` is `Bought` or `Refunded` | 403 |
| The round has started | 409, repeat later |
| A matching envelope is stored | 404 |

The answer has `Cache-Control: no-store`. Probabilities, salts and payment signatures never appear in logs, error texts
or other answers. A 404 for a bought entry is logged as an error with the entry id only: a buyer has paid and got
nothing.

## 6. Repeats and limits

Everyone may use the API and MCP, within a rate limit (Alex, 26 December).

| Action | A repeat |
| --- | --- |
| Submit the same envelope with its salt | Same answer, no second row |
| Prepare an entry without a salt | A new envelope every time, on purpose |
| Send the same signed payment | Same payment, one charge |
| Sign the same order again | Existing payment or finished result, no charge |
| Open a forecast, read anything | Safe, nothing changes |

- The limit is counted by IP address, for IPv6 by its first 64 bits, in the memory of the single `web` process, in one
  place for API and MCP. A restart resets it. *Proposed:* 600 reads and 300 writes a minute, high because many people at
  the venue share one address. An invalid request counts too.
- Above it the answer is 429 `requests.too_many` with `Retry-After`. `/api/health` has no limit.
- The address is the one nginx adds last to `X-Forwarded-For`; earlier values can be forged. If the domain goes through
  the Cloudflare proxy, that address belongs to Cloudflare. Check this before turning the limit on.

## 7. Seller numbers

Ivan approved the numbers on 26 December 2026. A buyer cannot see a forecast before paying, so the history of its seller
is the only thing to go by. Every entry of a round comes with `sellerStats`, or with null for a seller without history.
Null is not zero.

**Which entries count.** All entries of the seller in rounds of the same `kind`, on all deployments we serve, sold or not,
that are `revealed` or `unrevealed` at the time of the latest block. Only the 200 newest entries of each market are read,
of all kinds together. These do not count: voided rounds, rounds without a result, a forecast that can still be revealed,
and a revealed forecast without a single call, which means 45-55% for every asset. Unsold ones cost nothing and score
close to zero on average, so they could make a history longer and hide a bad mean. The seller cannot hide a loss this
way: the choice is made before the outcome is known. An entry that nobody has marked counts as unrevealed only when our
data is complete up to the reveal deadline: otherwise a delay of our reader would give an honest seller −160%.

**A call** is one asset of a revealed forecast on which the seller took a side. Probabilities are clipped to 20-80% first.
From 45% to 55%, both included, there is no side. A call is right when the side agrees with the outcome in the contract:
with equal prices "not higher" is right.

| Field | Meaning |
| --- | --- |
| `kind` | The kind of rounds that the numbers are about |
| `rounds` | How many entries count. An address has at most one in a round |
| `soldRounds` | In how many of them another address bought a copy |
| `unrevealedRounds` | In how many of them the forecast was never revealed |
| `calls` | How many calls there are. `accuracy` and `confidence` are about these |
| `accuracy` | The share of right calls, in basis points. Null without calls |
| `confidence` | The mean probability that the seller gave to the side of these calls, in basis points. Null without calls |
| `avgScore` | The mean score, where 10,000,000,000 is 100% of the price, rounded toward zero. An unrevealed entry is −160% |
| `assets` | The same entries by asset, see below |

**By asset.** `assets` has one element for each asset in the rounds of these entries, the most forecasts first:

| Field | Meaning |
| --- | --- |
| `feedId`, `symbol` | The asset. `symbol` is null for a feed that we do not know |
| `forecasts` | How many of the entries were in rounds with this asset, also unrevealed ones |
| `calls`, `accuracy`, `confidence` | As above, for this asset only |
| `higherCalls` | How many of the calls said that the price ends higher against the benchmark of the round |
| `avgScore` | The mean of the asset's own part of the score, rounded toward zero. An unrevealed forecast is −160% for every asset |

The score of an entry is the mean of the parts of its assets, so when all rounds have the same assets, the mean of these
`avgScore` is the `avgScore` of the seller, apart from rounding.

Each call is relative to the benchmark of its round, and one row can combine rounds with different benchmarks. So an
accuracy of 50% for ETH is not always about ETH against USD. The current templates all use USD.

**Example** with ETH and SOL:

| Forecast | Outcome | Score | Bought by others | Calls |
| --- | --- | --- | --- | --- |
| 70%, 40% | higher, higher | 9% | 2 | one right, one wrong |
| 52%, 80% | not higher, higher | 34.128% | 0 | one right |
| never revealed | | −160% | 0 | none |
| 90%, 50% | not higher, higher | −75.2% | 3 | one wrong, counted as 80% |

`rounds` 4, `soldRounds` 2, `unrevealedRounds` 1, `calls` 4, `accuracy` 5000, `confidence` 7250, `avgScore` −4801800000, which is −48.018%.

By asset:

| Asset | `forecasts` | `calls` | `higherCalls` | `accuracy` | `confidence` | `avgScore` |
| --- | --- | --- | --- | --- | --- | --- |
| ETH | 4 | 2 | 2 | 5000 | 7500 | −6503600000 |
| SOL | 4 | 2 | 1 | 5000 | 7000 | −3100000000 |

**How to read them**

- `confidence` well above `accuracy` means an overconfident seller.
- `accuracy` and `confidence` can be faked with one wallet: a seller of unsold forecasts can reveal only the right ones.
  `unrevealedRounds` and `avgScore` show it. Three random forecasts of 80% that are never revealed for each right one
  give an accuracy of 100% and a mean of −98.6%.
- `avgScore` gives every counted forecast the same weight regardless of price or copies sold, including unsold forecasts.
  A negative mean can still leave a buyer paying money overall. For example, a score of +85.6% on a 10 USDC forecast
  and −150.4% on a 1 USDC forecast average −32.4%. A buyer of one copy of each pays 8.56 USDC on the first and
  receives 1.504 USDC in compensation on the second, for a net cost of 7.056 USDC. The maximum score is 85.6%.
  For a seller who always states the same probability:

  | Stated | Right as often as stated | Right half of the time |
  | --- | --- | --- |
  | 60% | 5.6% | −3.6% |
  | 70% | 18.4% | −14.4% |
  | 80% | 38.4% | −32.4% |

- Unsold forecasts just outside the band, such as 55.01%, still count and score close to zero on average. Many of them
  can bring a bad mean toward zero, and then `confidence` is close to 5500.
- These numbers are information and no rating. They count unsold entries, which cost the seller nothing.
- The numbers of one asset come from fewer calls than those of the seller, so a difference between two assets proves even
  less. Show `calls` next to them.
- Null can also mean that the 200 newest entries were all in rounds of other kinds.
- A short history proves little. Somebody who guesses is right in at least 7 of 10 calls one time in six, and in at
  least 20 of 30 one time in twenty. The assets of one round move together, so two calls are less than two rounds.
- **All of this can be faked.** Wallets are free, so somebody can sell opposite forecasts from many and keep the lucky
  one. A second wallet can buy from the first at no cost, so `soldRounds` is no proof of demand. Leaving out purchases
  from the seller's own address removes only the simplest case.

**Our test wallets** trade with each other to fill the rounds. A script makes their forecasts, at random or by a simple
habit such as following the last move. Their addresses are in `shared/src/test-wallets.ts`, and each of their entries has the name in `testWallet`, which is null for everybody else. Pages must show it.

## 8. Code

- Slices in `app/src/features/`: `envelopes`, `rounds` (rounds, entries, trades, accounts, claims) and `payments` (also orders). They do
  not import each other; `composition/` connects them. Routes stay thin.
- Functions MCP needs too: list rounds, read a round, submit an envelope, build payment requirements with the data to
  sign, accept a payment, read its status, open a forecast, list claims, read an account.
- `shared/` gets the forecast hash, the text to sign, the phase, the feeds, our test wallets, and the tables
  `envelopes`, `payments` and `orders`. The worker uses the first two tables.
- `AppErrorKind` gets the statuses 401, 402, 429 and 503. An unexpected error is logged and gives 500, never an empty
  list.
- `web` gets one new variable, `BASE_SEPOLIA_RPC_URL`. It must not contain a paid key.
- Chain tests run on Anvil with `YouKnowMarket` and a test token, like the worker's, not on the trial contract. Anvil is
  used only in tests. The site and the real worker run there as two processes with one database: entries, purchases,
  delivery, and the claims after settlement.

Pull requests, each small: shared rules and tables; envelopes; rounds and entries; payments;
delivery; the claims function and health. Second step: the claims route, history and ratings.

## Done when

- [ ] The hash and the signature match the reference examples.
- [ ] An envelope with a wrong number of probabilities is rejected, and an entry without an envelope is not accepted.
- [ ] A copied hash does not give `envelopeReady` or the forecast, also when the copier bought their own entry.
- [ ] One payment sent twice at the same moment gives one row and one charge. So do two signatures for one order.
- [ ] Preparing the same forecast twice gives two different hashes and says nothing about the first.
- [ ] Above the rate limit the answer is 429, and a forged `X-Forwarded-For` does not avoid it.
- [ ] A payment signed for one entry is refused for another entry, another price or collateral, and for a purchase.
- [ ] After a failed payment the seller can sign the same entry again. The old signature still finds a payment.
- [ ] A payment with a wrong payee, amount, signature or time is refused and not stored.
- [ ] A forecast is refused before the start, without a purchase and with an old signature.
- [ ] When a node does not know a round or entry that `events` has, the answer is 503, and nothing is stored.
- [ ] A signed payment that is already stored is returned when its entry has changed or is gone.
- [ ] A prepared purchase is refused when its entry has another round, seller, forecast or price.
- [ ] With the node switched off every answer that needs it is 503.
- [ ] The log and all answers before the reveal contain no probabilities, salts or signatures, except the answer to the
  buyer and the one to the seller who submitted them.
