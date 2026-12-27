# Worker

Status: approved as a draft. Built so far: the skeleton in [worker/](../../worker/README.md) with the
lease, the heartbeat and a clean stop, the event reader, the transaction queue connected to both wallets, the loop
that collects prices, settling rounds, opening the hourly series and requested rounds, signed payments, revealing
forecasts, refunds, payouts, marking unrevealed entries, voiding, the table of problems, and the commands for an
emergency.

The worker is the background process that runs the market: it opens and settles rounds, submits signed payments, reveals
forecasts, sends payouts and copies contract events into the database. This file says what it must do and how it
survives failures. How it is hosted is in [deployment.md](deployment.md). Contract functions, events and errors are in
[contract.md](contract.md); this file uses its names.

Decided:

- A separate Node.js and TypeScript application in `worker/` at the top of the repository, with its own linter and
  Dockerfile. It runs as one process in its own container and is updated only by hand.
- It shares one SQLite file with `web`, and only the worker has keys.
- Contract events go into the database, and everyone reads lists and history from there.
- Rounds settle on Pyth prices. Forecasts are revealed right after settlement. The worker sends refunds and payouts.
- Agents pay with x402. The worker submits the payments, and a separate operational wallet pays the gas.
- A fix to the contract is a new deployment. Old rounds finish on the old one.
- The hourly template: 55 minutes, a reveal window of 1 hour, a void delay of 6 hours.

Everything marked *proposed* waits for approval. Retry delays and other small numbers are starting values that the code
may change.

Out of scope: checking a payment request and answering the agent (`web`), delivering forecasts to buyers (`web`), who
trades in the rounds, and the court market. The court market is another contract on another network with real money. The
worker neither watches it nor holds its keys.

## 1. How it works

The worker keeps no plan. It looks at the contract, finds what is missing and does it. After a crash it is enough to
start it again.

```mermaid
flowchart LR
  chain["Contract, Base Sepolia"] -->|events| reader["Event reader"]
  reader --> db[("SQLite")]
  web["web"] -->|payments, forecasts| db
  chain -->|state| rules["What is missing?"]
  db --> rules
  hermes["Hermes (Pyth)"] -->|signed prices| rules
  rules --> org["Organizer queue"]
  rules --> rel["Relayer queue"]
  org -->|transactions| chain
  rel -->|transactions| chain
```

Eight loops run in one process. A slow or failing one does not stop the others.

| Loop | Period (*proposed*) | Job |
| --- | --- | --- |
| Event reader | 3 seconds, decided | Copies contract events into the database |
| Prices | 3 seconds | Gets the missing signed prices of every open round, however old the boundary is |
| Payment check | 5 seconds | Ends payments that are late and finds intercepted ones (section 5, rules 5 and 7). Sends nothing and needs no wallet |
| Organizer sender | 3 seconds, none after a success | Opens, settles, voids and marks |
| Relayer sender | 1 second, none after a success | Submits payments, reveals, sends refunds and payouts |
| Reveal watch | 10 seconds | Reports sold entries at risk (`reveal_at_risk`, `forecast_missing`). Sends nothing, so a busy relayer queue does not hide a deadline |
| Problems | 10 seconds | Reports missing keys and closes the problems that nobody reports any more |
| Balances | 60 seconds | Warns before a wallet runs out of ETH |

A sender repeats one cycle: read the state, choose the single most urgent action, send it, wait for the result. It never
prepares a list of transactions in advance, because the state changes after each one.

**Where each fact comes from**

- Money, statuses and deadlines come from contract reads, not from the database.
- Entries are read from the contract by id, from 1 to `entryCount()`. Revealing therefore works even when event reading
  is behind.
- Only the buyers of an entry come from stored events, because the contract has no function that lists them. When fewer
  are stored than the entry's `sold`, the worker refunds those it knows and waits for the event reader to find the rest.
- "Now" is the timestamp of the latest block. The server clock is used only for timeouts, retry delays and the
  heartbeat.
- Never measure time in blocks: Base Sepolia produces one every 0.2 seconds.

## 2. Rounds

### Schedule

1. The first version runs one series: hourly rounds from the template `hour`, 55 minutes long, with ETH, SOL, BTC,
   HYPE and BNB against the dollar, a reveal window of 1 hour and a void delay of 6 hours. The assets come from `shared/src/feeds.ts`
   and are fixed in the contract when a round opens, so a change of the list applies only to rounds opened after it.
   Update our own sellers before the worker: a sale without a forecast for every asset of the round is refused.
2. Rounds start on the hour, HH:00, and end at HH:55. The five minutes in between are for settlement.
3. The next round is opened when the current one starts. Sellers and buyers get about an hour, and exactly one round of
   the series is open for them until the last one starts.
4. If the round of the next hour is missing and less than 10 minutes are left before it, the worker skips that hour and
   opens the one after it. If the round exists, the worker opens nothing until it starts. Otherwise two rounds would be
   open for the last 10 minutes of every hour.
5. Before opening a round of the series, the worker checks every deployment for a round with the same start and
   duration. If there is one, it opens nothing. A requested round (below) is checked the same way on its own deployment,
   and an existing round completes the request.
6. The series runs only on the deployment marked `current` in `shared/src/deployments.json`. All other steps run on every
   deployment in that list until its rounds are finished.
7. The series is off by default and is switched on with `ROUND_SERIES=hour` in the worker's env file. A new deployment
   must not start opening rounds before a trial round has passed.
8. The last hourly round is 22:00 to 22:55 on Sunday, 27 December, Chiang Mai time (15:00 to 15:55 UTC). It is later
   than the submission at 08:00 because the demo needs a live round. The worker opens no round of the series that starts
   later than `ROUND_SERIES_LAST_START`. After that the worker keeps running: it finishes the open rounds and still
   opens requested ones.
9. Until 23:00 that day there are also short rounds, one after another. `deploy/short-rounds.sh` requests a round from the
   template `demo` every 5 minutes, 10 minutes before its start, in the way described below.

**The jury round.** Only the organizer key can open a round, and only the worker may use that key while it runs. So a
person does not send the transaction. Instead, a command in the worker container adds a row to `round_requests`, and the
running worker opens the round. The command takes a template, the delay before the start, 2 minutes by default, and the
deployment, `current` by default. A new deployment gets its trial round this way before `current` moves to it. The
template `demo` is 5 minutes long, with a reveal window of 10 minutes and a void delay of 1 hour. The start is fixed
when the request is added, and is counted from the latest block. If the start has already passed, the request fails and is
not moved to a later time. The command waits for the result and prints the number of the round or the reason of the
failure. The delay is at least 30 seconds and at most 30 days, the limit of the contract. On a deployment whose contract
the worker has not found yet, the request waits, because nobody would collect the prices of the round.

While the market of a request cannot be read, the request stays `queued`, also after its start: an earlier process may
have opened the round, and a failed reading does not prove that it does not exist. The next successful reading finishes
it, with the number of the round or with the missed start, before the worker chooses its next transaction. Until then
the command says that the outcome is unknown. Nothing is ever opened after the start.

### What the worker does at each stage

| The contract shows | Action | Wallet | Safe to repeat because |
| --- | --- | --- | --- |
| The series is on, the next start is not after `ROUND_SERIES_LAST_START`, and it has no round; or a round was requested | `openRound` | Organizer | See section 4: the contract itself would accept a second one |
| Round open, `now >= start`, no start prices stored | Get and store the start prices | None | Same row in `price_updates` |
| Round open, `now >= end` | Get the end prices, `settleRound` | Organizer | `RoundNotOpen` |
| Round settled, entry without a score, reveal deadline not reached | `revealForecast` | Relayer | `AlreadyScored` |
| Round settled, reveal deadline reached, entry without a score | `markUnrevealed` | Organizer | `AlreadyScored` |
| Round open, `now >= end + voidDelay`, and it cannot be settled | `voidRound`, see section 3 | Organizer | `RoundNotOpen` |
| `claimableRefund` is ready | `claimRefundFor` for each buyer | Relayer | `RefundAlreadyClaimed` |
| `claimablePayout` is ready | `claimPayoutFor` | Relayer | `PayoutAlreadyClaimed` |

`revealDeadline` returns 0 for a round that is not settled or was voided, so the worker checks the status of the round
before it compares the deadline. A round is finished when every entry is paid out, every buyer is refunded and, unless
the round was voided, every entry has a score. An entry with a `blocked` claim (below) is read on, to see when somebody
else has paid it. Finished rounds are not checked again until the next start of the worker.

### Reveal

1. All entries with a submitted forecast are revealed, also those nobody bought. Otherwise they would get −160% in the
   rating. Sold entries go first.
2. A forecast belongs to an entry only if the deployment, `commitHash`, `roundId` and `seller` all match. The contract
   lets anyone commit a copied hash. Matching by hash alone could publish another seller's forecast before its round
   starts.
3. Before sending, the worker checks that the round is settled, computes the hash again, checks the number of
   probabilities and, last, simulates the call. If any check fails, nothing is broadcast. The simulation comes last
   because it already sends the forecast to the node.
4. If the server has no matching forecast for a sold entry, the worker cannot reveal it and reports `forecast_missing`. For
   an entry nobody bought it writes one line to the log. The seller can still
   reveal it directly.
5. The seller's collateral depends on this step. A missed reveal window costs 1.6 of the price for every sold copy, even
   if the forecast was right.

### Refunds and payouts

1. They are sent as soon as the contract reports them as ready. Nobody has to ask. Up to 20 of one market go into one
   transaction through Multicall3, the oldest round first. The contract pays the same participants whoever calls it.
   All of them are paid or none. When such a transaction is refused or reverts, each of its claims is sent alone, and
   only then failures are counted. Payments and reveals are never put together.
2. One participant who cannot be paid, for example an address blocked by USDC, must not stop the others. After five
   failures that come from the contract or USDC, not from the node, the claim is marked `blocked` in memory and reported
   once as `claim_blocked`. A refused simulation and a mined transaction that has reverted both count. It is tried again
   after a restart. When somebody else has made the payment, for example the participant, the problem is closed.
3. There is no deadline: a participant can also claim directly at any time.

## 3. Prices

1. Prices come from Hermes, with the key in the header `Authorization: Bearer`:

   ```text
   GET https://pyth.dourolabs.app/hermes/v2/updates/price/{second}?ids[]={feed}&ids[]={feed}&encoding=hex&parsed=true
   ```

   The answer holds the first price of each feed at or after that second. The contract accepts only that one, and only
   within 60 seconds. Each string in `binary.data`, with `0x` in front, is one element of `startData` or `endData`.
2. The worker asks for the start prices right after the round starts and stores them. This leaves almost the whole round
   to notice a key that has stopped working.
   Stored prices are used only for the same second and the same feeds: a chain reorganization can put another round under
   the same id. For the same reason a settled or voided round is read again until it has been closed for 5 minutes, and
   an entry until it has needed nothing more for 5 minutes. A payment or a reveal sent in between does not start these
   5 minutes again.
3. Before storing, it checks what the contract will check: every feed is present, the price is positive, and
   `prev_publish_time < second <= publish_time <= second + 60`. The first of these times is in `parsed[].metadata`. An
   answer without one of the feeds, or with a price of another second, says nothing about the price: it is handled like an
   outage.
4. To settle, it asks the price source for `updateFee` of both sets and sends exactly the sum. The fee is small but not
   zero on Base Sepolia.
5. Redirects are refused, so that the key does not reach another host. The key never appears in logs or error texts.

| Hermes answers | Meaning | Worker |
| --- | --- | --- |
| 404 within 5 minutes after the boundary | Usually too recent | Retries every 3 seconds, after a minute every 15 |
| 404 later, or the first price is over 60 seconds late or not positive | The price may not exist. "Voiding" below decides | Reports `price_missing`, keeps retrying every 5 minutes |
| 401, 403 | The key is missing, expired or not allowed for this feed | Reports `pyth_key_rejected` at once, retries every minute |
| 429, 5xx, timeout | Limit or outage | Waits longer each time, up to a minute. Reports `pyth_unavailable` after 3 minutes |

These problems are reported for one boundary of one round, and are gone when its prices are stored or the round is no
longer open. A key that is not set is reported in the same way as a rejected one, and also at the start of the worker if
there is a current deployment.

Without a working key nobody can settle: the contract is open to everyone, but only Hermes gives out signed prices. A
short outage costs nothing, because old prices stay available and can be fetched later. The team saw this work for
prices 45 days old.

**Voiding.** After `end + voidDelay` anyone may void a round, including the side that is losing. Settling stays possible
until someone does. The worker always prefers to settle, and voids only when both are true:

- the void delay has passed;
- the round cannot be settled, and this was found out after the void delay had passed. An older answer does not count.

Only these findings mean that a round cannot be settled:

- Hermes answers 404 for a boundary with no stored prices, and at the same time returns a current price for every feed
  of the round, and the prices of two other seconds: one hour before the boundary and 10 minutes ago. If a current price
  is missing or more than a minute old, or one of the two others is not found, the worker does not void and reports
  `price_unclear`. Every check must give this result for 30 minutes and at least 10 times in a row. Any other answer, a
  pause of more than 10 minutes between two checks and a restart of the worker start the count again.
- Hermes returns the first price at the boundary, and it is more than 60 seconds late.
- Both sets were fetched again, and the simulation of `settleRound` with the new sets, even if they fail the check in
  rule 3, is rejected with `BadOraclePrice` or `ExpoMismatch`.

One 404 proves little. Hermes also answers 404 when it does not know a feed ("Price IDs not found") and for a second that
is too recent, and its public code turns a failure to look up an old price into a 404 too. Current prices do not show
that old ones can be found, so the worker also asks for a second on each side of the boundary, and it asks for half an hour. An
archive that has stopped before the boundary then has no price of 10 minutes ago. An archive that runs again but has not
yet filled a gap around the boundary cannot be told from a price that never existed: only the wait protects from that.

Pyth's own `PriceFeedNotFoundWithinRange` does not count. The sets that reach the simulation hold prices of the right
second, so this error means that the signed data is incomplete or does not match them. A person looks at it.

A 404 within 10 minutes after the boundary proves nothing, because the price may still come. The contract allows a void
delay of only one minute.

Stored prices go first. If the worker has both sets, it voids only when the simulation of `settleRound` with them is
refused with one of the same two errors: the settlement may be waiting only for cheaper gas. If Hermes says now that a
stored price came too late and the other set is missing, the worker does not void.

`BadOraclePrice` includes a start price published at or after the end of the round. Until the void delay has passed, a
refused settlement is only simulated again, at most every 15 seconds, and costs no gas.

Any other failure of `settleRound`, such as `BadOracleData`, `InsufficientFee` or another Pyth error, is reported as
`settlement_late` and goes to a person.

The worker makes this check once a minute for each round, one round in a step. The round that has waited longest goes
first, so slow answers or many overdue rounds make the checks rarer, but every round gets its turn. With so many overdue rounds
that a round is checked less often than every 10 minutes, a 404 voids nothing and a person decides. Only the first
attempt to settle a round goes ahead of the checks. Repeated attempts come after them, and take at most every second
step, so that they do not hold up opening and marking either. Of the rounds that are due, the one whose last attempt is
the oldest goes first, so rounds that never settle do not take the turn of the others. If the new prices are accepted
after all, the worker stores them and settles the round.

The worker never voids because of a rejected key, a limit, an outage or missing gas. Those can be repaired, and voiding
would take the compensation from buyers and the fee from sellers. A person decides.

## 4. Transactions

A transaction sent twice can open a second round, and one lost can cost a seller the collateral. This section is the
core of the worker.

### One queue per key

| Key | Sends | Needs |
| --- | --- | --- |
| Organizer: the wallet that deployed the contract | `openRound`, `settleRound`, `voidRound`, `markUnrevealed` | ETH for gas and the Pyth fee |
| Relayer: the operational wallet, fixed in the contract | Signed payments, `revealForecast`, `claimRefundFor`, `claimPayoutFor` | ETH for gas. Holds no USDC |

The two queues are independent, so settlement does not wait for payments. Within a queue only one transaction is in
flight.

Order in the relayer queue:

1. reveals with less than a quarter of their window left (*proposed*);
2. payments, the one that expires first comes first;
3. other reveals;
4. refunds and payouts.

Order in the organizer queue: settle, void, settle again after a failure, open, mark.

### Sending

1. Simulate the call and estimate its gas. If the contract answers that the work is already done, stop here. The gas
   limit is the estimate plus a quarter.
2. Set the fees: twice the current base fee plus the priority fee, but never above `MAX_FEE_GWEI`. If the current price
   itself is above that limit, send nothing, report `gas_price_high` and try again later.
3. Check that the balance covers the most the transaction can cost, including the fee Base charges for publishing its
   data. If not, report `gas_empty` and leave this action alone for a while, as after a failure. Other actions go on,
   because a cheaper one may still be affordable. The problem ends with a top-up or when the same action is affordable.
4. Choose the nonce, sign, and store the row in `transactions`: wallet, nonce, hash, signed bytes and an action key such
   as `open:<market>:<start>:<duration>`. The same database transaction checks that this worker still holds the lease
   and that the wallet has no other open nonce. If either check fails, nothing is stored or broadcast. The lease is
   checked in the same way when another attempt is stored and when rows are closed or reopened.
5. Only then broadcast the stored bytes.
6. Wait for the receipt. If it is a success, close the row. If the transaction reverted, the nonce is used: close the
   row as failed and read the state again.
7. No receipt after 30 seconds: broadcast the same bytes again. After 60 seconds sign the same call with the same nonce
   and gas limit and with higher fees, store it as another attempt and broadcast it. Each fee is the larger of 20% more
   and a fresh calculation by rule 2, and never above `MAX_FEE_GWEI`. Do this only while the node answers with a fresh
   block and the nonce is unused, and at most five times since this process started: the stored attempts do not count,
   so a restart allows five more. Then, or when the limit leaves no room for a higher fee, only repeat the last
   attempt and report `transaction_stuck`.
8. Any attempt may be the one that is mined, so look for the receipts of all of them.

Storing before broadcasting is what makes a restart safe. A lost answer from the node says nothing about the
transaction, and the row tells the next process exactly what may already be on the way. A repeat with the same nonce can
never be executed twice.

`openRound` needs this most: the contract does not reject a second round with the same start. While an `open:` row is
not closed, the worker opens nothing else.

**One step of a sender** either moves the open transaction forward or starts a new one. It waits for a receipt for up to
10 seconds and then returns; the next step continues from the database, and so does a restart. All requests of a step
share one deadline of 22 seconds. After the deadline the step fails and does nothing more, so it stays within its
25 seconds. When a transaction has succeeded, the next step starts at once.

**What the queue does not know.** It takes an action from the code of rounds, payments or payouts: the action key, the
call, the value, and the contract errors that mean "already done". When a contract rejects the simulation, the queue tells
that code the error and the block, but not when the node failed. That code may also change its own rows in the two
database transactions that store the first attempt and close the last one; section 5 needs this for payments. The queue
itself has no rules about rounds or money.

**A transaction stays stuck.** Its wallet sends nothing else until the nonce is used, so a person acts at once:

1. Compare the last fee with the current gas price, and the balance with the cost. If either is too low, top up the
   wallet or raise `MAX_FEE_GWEI`, whatever a block explorer shows: it may not list waiting transactions.
2. Otherwise look up the wallet's nonce and the hashes from the log in a block explorer. If one is mined, or none is
   known, the node is at fault: change `BASE_SEPOLIA_RPC_URL`.
3. Recreate the worker's container. It finds the receipt or broadcasts the stored bytes again, and may raise the fee
   five more times. `docker compose restart` is not enough: it keeps the old env values.
4. Do not delete the row in `transactions` and do not send anything from this key by hand. While this lasts, a round can
   be settled and an entry revealed with the commands from section 10, which use another wallet.

### Nonces

1. The nonce is the wallet's transaction count at the latest block. With no open row in `transactions`, the count at the
   pending block must be the same.
2. If it is higher, somebody else sends from this key, or the database was restored from an older copy. The worker waits
   until the counts are equal, reads the state again, and reports `foreign_transaction` if that takes more than a
   minute. If it is lower, the two answers come from different nodes: wait in the same way and report `rpc_behind`.
3. If an open row has a nonce that is already used, and for a minute none of its attempts has a receipt, another
   transaction took the nonce. Close the row as `superseded`, read the state again and report `foreign_transaction`.
   Otherwise this row would block the queue forever. The row keeps the number of the block that showed the nonce as
   used, and rule 4 applies to it: a node that is behind could hide a round that was in fact opened.
4. After a transaction is mined or `superseded`, the worker reads only at that block or later. Different nodes stand
   behind a public address, and one that is behind would show the old state. If a node does not know the block yet,
   repeat the read.
5. A new nonce is always higher than every nonce of this wallet that `transactions` shows as used. A lower count usually
   means that the node is behind: wait and read it again. If a node with a fresh block still returns the lower count
   after a minute, a chain reorganization has dropped the transaction. Reopen the attempts with the first unused nonce,
   broadcast their stored bytes again and report `transaction_dropped`. Whatever state its payment had, it goes
   back to `sent` in the same database transaction. When the order was signed again and the newer payment was closed as
   `done` by this transaction, the newer one goes back to `queued`. A row that reverts twice counts as one revert.
6. The count is compared on every step, also while a transaction is open: when an earlier one is dropped, the open one
   cannot be mined, whatever its fee. The dropped one is sent first. This is the only case in which two nonces are open.
7. A dropped nonce is not repeated if it was `superseded`, is not in the table, or a later transaction has the same
   action key: the action could be done twice. For the same reason, before a dropped or an open transaction is sent
   again, the worker looks for the receipts of all other attempts with the same action key. A `superseded` one is public
   and can still be mined after a reorganization. If one has succeeded, the open one is not sent. In all these cases the
   worker reports `nonce_gap`, sends nothing and leaves it to a person.
8. An action is chosen in the same step that sends it, from the state at the block that gave the count. After any wait
   it is chosen again: a dropped `openRound` may have been mined in the meantime.

### Failures

1. Retry delays grow from 5 seconds to 5 minutes. For settlement, reveals and payments they stop growing at 15 seconds.
2. A delayed action does not block the queue: the sender takes the next one. This also holds for a call that the node
   cannot simulate for another reason than a revert. Only a node that does not answer or limits requests stops the
   queue.
3. Three failures of the same action in a row report a problem. The delays and the count are kept in memory and start
   again after a restart.
4. These errors mean "already done", not a failure: `RoundNotOpen`, `AlreadyScored`, `RefundAlreadyClaimed`,
   `PayoutAlreadyClaimed`. The worker reads the state again and moves on.

## 5. Signed payments

`web` checks the signature, amount, payee, times and that the forecast was submitted, and adds a row to `payments` as
`queued`. The worker does the rest.

| State | Meaning |
| --- | --- |
| `queued` | Accepted by `web`, and no transaction with it is open |
| `sent` | A transaction is stored and may be on the way |
| `done` | The contract has the entry or the purchase. `entryId` and `txHash` are filled in |
| `failed` | It will not become an entry or a purchase. `reason` says why |

1. Among payments that have not failed, one is unique by chain, `from` and `nonce` of the authorization. The same
   signature sent again returns the same row. The nonce of a new entry depends only on the order, so a seller who signs
   the same order again after a payment has failed gets a new row with the same nonce. The worker then looks only at the
   newest one.
2. Before it sends a `queued` payment, the worker checks that the round has not started, `validBefore` has not passed
   and is not later than the round start, and for a new entry that the database holds a matching forecast. It computes
   the hash again from the stored forecast and the payment's own `round_id` and `from_address`, compares it with the
   payment's `commit_hash`, and checks that the number of probabilities equals the number of assets in the round. If
   something does not match, nothing is sent and the payment becomes `failed`. Otherwise the entry could be sold but
   never revealed, and the seller would lose the collateral. For a purchase it compares the round, seller, `commitHash`
   and price of the entry with the payment: after a chain reorganization the same id can belong to an entry the buyer
   has not agreed to. The round is read at a fresh block, as in rule 4. Status 0 means that the node does not know the
   round yet: the worker tries again and does not fail the payment. A `sent` payment is not checked this way: except for
   rule 5 it follows section 4 until its nonce is used, even after the round has started.
3. Before every attempt it asks the contract about `accounted(from, nonce)`. If it is true, the authorization was
   already used by an entry, a purchase or a return. The contract does not say which, and a buyer whose payment was
   returned may have bought the same entry in another way. So the worker waits until the events are stored up to the
   block of this answer and looks there. `InterceptedReturned` with this signer and nonce means `failed`, reason
   `returned`. Otherwise `ForecastCommitted` of this seller, round and `commitHash`, or `ForecastBought` of this buyer and
   entry, means `done`, and gives `entryId` and `txHash`. If there is neither, the worker reports `payment_unclear` and
   changes nothing. It asks for `accounted` at a new block every time: a chain reorganization can undo the answer. Only
   a new answer "false" lets the payment be sent again or expire, never a missing event alone. This also covers a database restored from an older copy.
4. This rule is for a `queued` payment. One rejection is not final. A node that is behind can answer `UnknownEntry` or
   report too little money for a valid payment. After a named contract error or a USDC error the worker waits 5 seconds
   (*proposed*) and simulates again on a fresh block: later than the first one, not older than any block the worker has
   seen, and at most 10 seconds behind the server clock (*proposed*). At that same block it first reads `accounted`
   again. If it is true, rule 3 applies. Otherwise the payment becomes `failed` only if this simulation is rejected too.
   `NonceNotForThisCommit` and `NonceReservedForCommits` are final at once: they depend only on the signed payment.
   Meanwhile other payments go on. Node errors and timeouts are not rejections, and the worker tries again. A `sent`
   payment never becomes `failed` because of a rejected simulation: an earlier attempt may still be mined. Its nonce
   must be used first; only rule 5 is an exception. After a revert or `superseded` the payment goes back to `queued`,
   and the worker reads `accounted` before it does anything else with it. After three reverts (*proposed*) it becomes
   `failed`, reason `reverted`: a payment that passes the simulation and reverts on chain would otherwise burn the
   relayer's gas until the round starts. Reverts are counted in `transactions`: the different nonces with a `reverted`
   attempt of this payment. A restart does not reset the count, and several attempts with one nonce count once.
5. A payment nobody could submit in time becomes `failed` when `validBefore` has passed. For a `sent` payment,
   `accounted` must also be false at a block after that moment. No answer from the node never means `failed`. This rule
   does not wait for the nonce to be used. The row in `transactions` stays open and is finished as in section 4, and a
   revert or `superseded` after that moment does not change the payment. The payment check does this, so it also works
   while the relayer's transaction is stuck.
6. The row in `transactions` and the state of its payment change in one database transaction, when the bytes are stored
   and when the result is known.
7. A rejected payment takes no money. But until `validBefore` anyone who has the authorization can submit it to USDC
   directly, even if the worker never broadcast it. So the worker checks every failed payment every 5 seconds until a
   block after `validBefore`, and once more after a restart. If `accounted` is true, rule 3 applies. If USDC has used the
   authorization and the contract has not accounted it, the reason becomes `intercepted` and a person is called at once.
   The money can be returned only while the wallet still accepts the signature, and a smart wallet may stop accepting it
   at `validBefore`. USDC does not tell a used authorization from a cancelled one, so the person first checks the
   transaction as [contract.md](contract.md) requires, and only then returns the money with `returnIntercepted`. The
   worker sees the return and changes the reason to `returned`. When there are more payments than one step can check,
   the next step goes on where this one stopped, so every payment gets its turn. A step that has no time left for even
   one payment fails.
8. *Proposed:* `web` accepts no new payments when the row `payments_ready` of `worker_status` is missing or older than a
   minute. The relayer's loop renews it at least every 20 seconds while it is free to send, has enough ETH and the gas
   price is within the limit (section 7). So it stops with a silent worker, missing keys, low gas, a stuck transaction or a node that is behind.
   It is not a loop: its age is a pause of payments, not a hanging worker. The state of accepted payments stays readable.
9. The worker sends a payment to the market in its row. If it does not know that market, because the site was updated and
   the worker was not, it reports `unknown_market`, sends the other payments, and lets this one expire.

`reason` of a `failed` payment. The participant sees it.

| Reason | Meaning |
| --- | --- |
| `expired` | Not submitted before `validBefore` |
| `rejected: <error>` | The contract or USDC refused it twice, for example `rejected: SoldOut` |
| `reverted` | Three transactions with it were mined and reverted |
| `no_forecast`, `forecast_mismatch`, `wrong_forecast_length` | Rule 2: the stored forecast is missing or does not fit |
| `entry_changed` | Rule 2: the entry id now belongs to another round, seller, price or forecast than the buyer agreed to |
| `valid_too_long` | Rule 2: the authorization ends after the round start |
| `intercepted` | Somebody else has submitted it to USDC, or the signer has cancelled it |
| `returned` | It was intercepted, and the money is back |
| `cancelled` | Set by a person: the signer has cancelled the authorization, and no money has moved |
| `unknown_market` | Rule 9 |

## 6. Reading events

The reader has its own specification: [worker-events.md](worker-events.md). The other sections rely on this:

1. Each deployment has its own cursor. After a stop the reader continues from it, and the last 5 minutes are read again
   every minute, which corrects a reorganized chain.
2. Events and the cursor are saved in one database transaction. Deleting the `events` and `cursors` rows is safe: the
   worker builds them again from the chain.
3. Several contract reads go into one request through Multicall3, about 480 at most: a node refuses larger requests.

If the latest block is more than a minute older than the server clock, the node is stuck. The worker reports
`rpc_behind` and opens no rounds until it recovers.

## 7. Gas

On 26 December the gas price was 0.006 gwei. Gas per call is an estimate based on a similar contract: about 270,000 for
a commit, 290,000 for a settlement and 50,000 to 175,000 for the other calls. It must be measured again on the deployed
contract. By this estimate a round with four entries and four purchases costs the relayer roughly 0.00002 ETH. The price
can rise at any time, so the limits below leave a wide margin.

| Balance (*proposed*) | What happens |
| --- | --- |
| Below 0.002 ETH on either wallet, checked every minute | `gas_low`: a person tops it up |
| Relayer below 0.0005 ETH | `payments_paused`: the worker sends no payments, and `web` accepts none. The rest is kept for reveals, refunds and payouts |
| Gas price above `MAX_FEE_GWEI` | `payments_paused` too: an accepted payment could not be sent |
| Not enough for the next transaction | `gas_empty`: the worker keeps checking and continues by itself after a top-up |

Payments stop first because a payment that was not accepted costs nobody anything, while a missed reveal costs the
seller the collateral.

## 8. Start and stop

**Before the first transaction** the worker checks the following. It exits with a clear message if something is wrong,
and keeps trying if the node does not answer:

- the node reports chain 84532;
- both wallet keys are set and valid, or neither is;
- on the current deployment `organizer()` and `relayer()` equal the addresses of its two keys, the two differ, and
  `usdc()` and `priceSource()` match `shared/src/deployments.json`;
- if `ROUND_SERIES=hour`, `ROUND_SERIES_LAST_START` is a valid time with a time zone;
- the database can be written.

A requested round on another deployment is opened only if that deployment passes the same checks.

A missing Pyth key or low gas is a problem to report, not a reason to exit: payments and payouts still work.

**Without wallet keys** the worker runs, reads events and sends nothing. It says so once in the log. The two senders do
not start and have no row in `worker_status`, so they do not count as silent. This lets the event reader run on the
server before the wallets exist. One key without the other is a mistake, and the worker exits. With both keys but no
current deployment there is nothing to send yet, and the check of the addresses waits for the deployment.

Once there is a current deployment, missing keys are a problem: rounds are not settled and payments are not sent. The
worker reports `no_wallet_keys`, and `web` accepts no payments while it is open. On start the worker deletes the rows of
senders that do not run from `worker_status`, otherwise old ones would look silent forever.

**Keys.** The organizer and the relayer are two separate wallets, created for this market on Base Sepolia. They are used
for nothing else and never on a main network, so a leaked key costs only test money.

**One worker at a time.** The worker holds a lease: a row with its random id and the time of the last renewal. A second
process waits until the lease is 30 seconds old. The lease is checked in the same database transaction that stores a
signed transaction, so a process that lost it cannot send anything new. This protects against a second container on the
server, not against the same keys used elsewhere.

**On start** all loops begin at once. Each sender first resolves every open row of its own wallet in `transactions`: it
looks for receipts, and broadcasts the stored bytes again if there are none. Only then does it look for new work. It
never waits for the other wallet, so a stuck payment does not stop settlement.

**On `SIGTERM`** it takes no new work, waits up to 25 seconds for the transactions in flight, releases the lease and
exits. If a transaction is still open, its row stays, and the next start picks it up.

| It stops | After the restart |
| --- | --- |
| Before the row in `transactions` is stored | Nothing was sent. The action is still missing and is done again |
| After storing, before or during the broadcast | The same bytes are sent again. The nonce allows only one execution |
| After the broadcast, before the receipt | The receipt is found, or the bytes are sent again |
| For longer than a round | The missed hour is skipped. The old round is settled with stored or old prices, then revealed and paid out |
| For longer than the void delay | Anyone could have voided the round. If nobody did, the worker gets the prices and settles it |

## 9. Database

Tables shared by `web` and the worker. The rules for transactions, locks and schema changes are in
[deployment.md](deployment.md#database).

| Table | One row | Key | Written by |
| --- | --- | --- | --- |
| `envelopes` | A submitted forecast: `probs`, `salt`, `roundId`, `seller` | chain, market, `commitHash` | `web` |
| `payments` | A signed payment and its state | `id`; chain, `from` and `nonce` among those that have not failed | `web` adds it, the worker changes it |
| `events` | A contract event with its data as JSON | chain, transaction hash, log index | Worker |
| `cursors` | The last stored block of a deployment | chain, market | Worker |
| `price_updates` | Signed prices for one boundary | chain, market, `roundId`, `start` or `end` | Worker |
| `transactions` | One signed attempt: wallet, nonce, hash, bytes, action key, state | chain, hash | Worker |
| `round_requests` | A round requested by a person | Request id | The command adds it, the worker changes it |
| `worker_status` | The lease, the last completed step of each loop, and `payments_ready` | Name | Worker |
| `worker_problems` | A problem: code, subject, since when, when it was resolved | Code and subject | Worker |

The columns that `web` and the worker must agree on (*proposed*):

- `payments`: `id` (random), `chain_id`, `market`, `kind` (`commit` or `buy`), `round_id`, `entry_id`, `commit_hash`,
  `price`, `collateral`, `from_address`, `valid_after`, `valid_before`, `nonce`, `signature`, `state`, `reason`,
  `tx_hash`, `created_at`, `seller`. `entry_id` is empty for a commit until it is `done`. For a purchase `collateral` is empty, and
  `seller` and `commit_hash` say which forecast the buyer agreed to. `seller` is empty for a commit.
- `envelopes`: `chain_id`, `market`, `commit_hash`, `round_id`, `seller`, `probs` (JSON), `salt`, `created_at`.
- `price_updates`: `chain_id`, `market`, `round_id`, `boundary` (`start` or `end`), `second` (the time of the boundary),
  `feeds` (JSON, the feeds that the round needs),
  `data` (JSON, the elements of `startData` or `endData`), `created_at`. Only the worker and its commands use it.
- `round_requests`: `id`, `chain_id`, `market`, `template`, `start`, `state` (`queued`, `done`, `failed`), `reason`,
  `round_id`, `created_at`.

Only the worker uses `transactions`: `chain_id`, `hash`, `wallet`, `nonce`, `action_key`, `signed_bytes`, `state`,
`block_number`, `created_at`, `closed_at`. Attempts of one transaction share the wallet and the nonce, and are closed
together:

| State | Meaning |
| --- | --- |
| `open` | May still be mined |
| `succeeded`, `reverted` | This attempt was mined |
| `replaced` | Another attempt with this nonce was mined |
| `superseded` | A transaction that is not in the table took the nonce |

Rules:

- The table definitions live in `shared/src/db`. `web` and the worker both create the tables from them, which is safe to
  run twice.
- Addresses and hashes are stored in lowercase.
- Round and entry ids start at 1 on every deployment, so an id is always stored with its chain and market.
- Amounts, scores, prices and ids are stored as decimal strings. SQLite integers in JavaScript lose precision above
  2^53.
- `transactions` holds signatures and forecasts inside the signed bytes. Treat it like `envelopes`: never log it or show
  it.
- Phases, ratings and "what to do next" are not stored. They are computed.

## 10. Health and problems

1. Each loop writes the time of its last completed step, also when there was nothing to do. A sender writes it after
   every transaction or retry. A timer must not write it, otherwise a hanging loop looks alive.
   A fresh row says that the loop runs, not that it can do its work. So `web` does not look at the loops to decide
   whether to accept payments, but at `payments_ready` (section 5, rule 8). A worker that
   cannot submit payments does not renew this row, and it is too old after a minute.
2. Every network request has a timeout: 10 seconds for the node, 15 for Hermes.
3. Every problem is a row in `worker_problems`: its code, its subject (a round, an entry, a wallet or a payment), since
   when, and when it was resolved. The worker writes only changes. A problem is resolved when its cause is gone, or when
   nobody has reported it for 15 minutes: a person may have settled the round, or the worker was restarted. This time
   does not run while a loop is failing, because then silence says nothing.
4. On start every loop gets a row in `worker_status`, unless it has an old one. So a loop that never completes a step,
   and a worker that crashes again and again, look silent.
5. `/api/health` reports the oldest of these times, how far event reading is behind, and the codes of open problems. It
   shows no addresses, keys or error texts, because it is public.
6. *Proposed:* the check on the host reads this answer and sends the message to the team's Telegram group, once when a
   problem appears and once when it is gone. The bot token stays out of the worker.
7. The container log has one line per transaction (action key, hash, result) and per problem. It never contains keys,
   signed bytes, payment signatures, salts or unrevealed probabilities.

| Code | When | What a person does |
| --- | --- | --- |
| Worker silent | No completed step for 3 minutes | Look at the log, restart the worker |
| `market_unreadable` | The rounds of a market in `shared/src/deployments.json` could not be read for 3 minutes. Until then the series opens nothing, because the next round may exist there already | Check the node and the address. Remove a wrong address and update the worker |
| `settlement_late` | A round is not settled 10 minutes after its end | Look at the error in the log, run the `settle` command |
| `reveal_at_risk` | A sold entry is not revealed and half of the window has passed | Run the `reveal` command |
| `forecast_missing` | A sold entry has no matching forecast on the server | Ask the seller to reveal it |
| `pyth_key_rejected` | Hermes answers 401 or 403, or there is a current deployment and no key | Put a new key into the env file, recreate the worker's container |
| `pyth_unavailable`, `price_missing` | Section 3 | Check Hermes. If the price does not exist, the round will be voided |
| `price_unclear` | The void delay has passed, and Hermes does not find the price of the boundary, and not all of the current and other old prices that it is asked for either | Check the feed ids and the key's access. If the price does not exist, call `voidRound` from another wallet: it is open to everyone |
| `gas_low`, `payments_paused`, `gas_empty` | Section 7 | Top up the wallet. For `payments_paused` look at the details first: when they name the gas price, do as for `gas_price_high` |
| `events_behind`, `rpc_behind` | More than a minute behind | Check the node, switch the URL |
| `payment_intercepted` | Section 5 | Find the USDC transaction with this signer and nonce, soon. If it holds `AuthorizationUsed`, followed directly by a `Transfer` from the signer to the market for exactly the amount of the payment, stop the worker, call `returnIntercepted` and start it again. If it holds `AuthorizationCanceled`, no money has moved: run `UPDATE payments SET reason = 'cancelled' WHERE id = '<id from the log>'` in the database. Both close the problem |
| `payment_unclear` | Section 5, rule 3: the contract has accounted for a payment, and the stored events do not say how | Look for missing events. Deleting the `events` and `cursors` rows makes the worker read them again |
| `unknown_market` | `web` accepts payments for a market that the worker does not know | Update the worker |
| `transaction_stuck` | No attempt is mined after the last fee increase | Follow the steps in section 4 |
| `foreign_transaction` | Section 4 | Find who else uses the key |
| `transaction_dropped` | A mined transaction disappeared in a chain reorganization | Nothing at first: the worker sends it again. Look at the log if it stays open |
| `nonce_gap` | A reorganization dropped a transaction that is not safe to repeat (section 4, Nonces, rule 7) | Stop the worker. From its wallet, send 0 ETH to the same wallet with exactly the nonce from the log. Offer twice `MAX_FEE_GWEI`, so that it also replaces an old transaction that is still waiting. If the node answers "nonce too low", the nonce is no longer free: send nothing. In both cases start the worker. It checks everything again and reports the next nonce if there is one |
| `no_wallet_keys` | There is a current deployment, but both wallet keys are missing | Put the keys into the env file, recreate the container |
| `gas_price_high` | The gas price is above `MAX_FEE_GWEI` | Wait, or raise the limit and recreate the container |
| `action_failing`, `claim_blocked` | The same action keeps failing | Look at the log |

Nobody sends transactions from the worker's keys by hand while it runs. Two commands help in an emergency:
`settle <round>` and `reveal <entry>`. Both take the deployment, `current` by default. They run in the worker's image,
read the prices and the forecast from the database, or the prices from Hermes, and sign with a different wallet whose
key the person supplies in `HELPER_PRIVATE_KEY`. A key of the worker is refused. They print no forecast. The contract accepts both calls from anyone.

`reveal` makes the same checks as the worker (section 2, Reveal, rules 2 and 3), in the same order, and has no option to
skip one: the deployment, `commitHash`, `roundId` and `seller` match, the round is settled, the hash and the length are
right, and the simulation succeeds. If it looked a forecast up by hash alone, an entry with a copied hash would find
another seller's forecast. Broadcasting it would publish that forecast before its round starts, even if the call
reverts.

## 11. Configuration

| Variable | Meaning |
| --- | --- |
| `BASE_SEPOLIA_RPC_URL` | The node |
| `PYTH_API_KEY` | The Hermes key |
| `ORGANIZER_PRIVATE_KEY`, `RELAYER_PRIVATE_KEY` | The two wallets. Set both, or neither to only read events |
| `HELPER_PRIVATE_KEY` | The wallet of a person, only for the commands `settle` and `reveal`. Never in the env file |
| `ROUND_SERIES` | `off` (default) or `hour` |
| `ROUND_SERIES_LAST_START` | Start of the last round of the series, with a time zone: `2026-12-27T10:00:00+07:00`. Required when the series is on |
| `MAX_FEE_GWEI` | The highest gas price the worker may offer, 1 by default |
| `DATA_STORE`, `SQLITE_PATH` | The database. Set in `deploy/compose.yaml` |

Deployments, ABIs, feeds and round templates come from `shared/`; the contract deployment writes the addresses there.
They are part of the image, so a new deployment or template reaches the worker with a manual update.

## 12. Code

- The worker is its own package in `worker/`, next to `app/`. It imports nothing from `app/`, and `app/` imports nothing
  from it. They meet only in the database and in `shared/`.
- `shared/` holds what both must agree on: ABIs, deployments, feeds, round templates, the forecast hash and the table
  definitions. Two copies of the hash or of a table would drift apart, and a wrong hash costs a seller the collateral.
- The entry file only starts and stops the loops.
- The choice of the next action is a pure function: state in, one action or nothing out. It has no network and no clock
  of its own, so most of the rules above can be tested without a chain.
- The transaction queue is tested against Anvil, a local node from Foundry, with chain id 84532 and `YouKnowMarket`
  deployed on it with a test token. It is used only in tests. These tests have their own command and CI job, because
  they need Foundry; `pnpm validate` still needs only Node.
- viem for the chain, `node:sqlite` for the database.
- The image is built from the repository root, because it needs `shared/`.

## 13. First version and later

**First version**, in this order. Each step is useful without the next one.

1. Event reader with cursors, the lease and the heartbeat.
2. The transaction queue with stored attempts. It has no actions yet, so it sends nothing until step 3.
3. Prices, opening and settling: `round_requests` and the `settle` command.
4. Reveal and its command, refunds, payouts, marking and voiding.
5. Problems in `/api/health` and messages to the team's Telegram group.
6. The hourly series. It does not run overnight before a test message from step 5 has arrived.
7. Signed payments.

Steps 1 and 2 can start as soon as the ABI is in `shared/`, before the contract is deployed. One deployment is planned,
but the code takes the deployment as a parameter from the start, because a fix is always a new one.

**Later**

| What | Until then |
| --- | --- |
| Day, week and month rounds | Only the hourly series and requested rounds |
| `returnIntercepted` as a worker command | By hand, with the worker stopped |
| A second machine that settles late rounds | A person runs the `settle` command |
| A spare node that is used automatically | A person changes the URL |
| Following a mined transaction until its block is `safe` | A payment can show `done` although a chain reorganization removed it. Other actions repair themselves, because the worker reads the state again |

## Rejected

The second, the third and the fourth are team decisions, the others are *proposed*.

| Option | Why not |
| --- | --- |
| A saved plan or a job queue for rounds | It can disagree with the contract. The contract already holds the state |
| Loops inside Next.js | A site update would stop settlement |
| One key for everything | Payments and settlement would wait for each other, and the operational wallet would control rounds |
| Several transactions in flight per key | Faster, but one stuck transaction blocks the ones behind it, and recovery is harder. The load is small |
| Sending payments from `web` | The process open to the internet would need a key |

## Done when

- [ ] Hourly rounds open, settle, reveal and pay out for three hours without a person.
- [ ] The worker is killed at each point of the table in section 8. The round is settled, no second round has the same
  start, and nobody was paid or charged twice.
- [ ] One payment submitted twice gives one entry and one charge.
- [ ] A seller who disappears right after committing still gets the forecast revealed and the payout.
- [ ] A copied hash committed by another seller does not make the worker or the `reveal` command broadcast the original
  forecast.
- [ ] After the `events` and `cursors` rows are deleted, the site shows the same history again.
- [ ] With a wrong Pyth key a message arrives, and after the right key is set the round settles.
- [ ] A round whose old price gets a 404 is not voided while a feed has no current price, and is voided after the void
  delay when all have one and the 404 has lasted for 30 minutes.
- [ ] A round that is not settled or was voided never gets `markUnrevealed`.
- [ ] A forecast with a wrong number of probabilities is never submitted.
- [ ] On Anvil, the queue is interrupted before storing, after storing and after broadcasting `openRound`. Each time
  exactly one round exists after the restart.
- [ ] On Anvil, a transaction that is not mined gets a higher fee, at most five times and never above `MAX_FEE_GWEI`.
- [ ] On Anvil, a transaction sent from the same key by somebody else does not block the queue forever.
- [ ] On Anvil, a mined transaction that a reorganization drops is sent again, also when a later one is open, and a
  reverted one is closed.
- [ ] On Anvil, a round is not opened twice when a `superseded` transaction is mined after a reorganization.
- [ ] On Anvil, a restarted worker recovers from `transaction_stuck`.
- [ ] A worker that has lost the lease cannot store or broadcast a new transaction.
- [ ] Without wallet keys the worker reads events and sends nothing. With only one key it does not start.
- [ ] With a stuck relayer transaction, a restarted worker still settles rounds.
- [ ] A round is not voided when Hermes returns an incomplete set.
- [ ] A payment that someone else submits to USDC directly is reported as intercepted, also when the worker never
  broadcast it.
- [ ] A returned payment of a buyer who then bought the same entry in another way is `returned`, not `done`.
- [ ] A valid payment rejected once by a node that is behind still becomes an entry or a purchase.
- [ ] With the relayer below its limit no payments are sent, but reveals and payouts continue.
- [ ] A second worker started on the server sends nothing.
- [ ] An old round finishes on the old deployment after `current` has moved to a new one.
- [ ] After the round that starts at `ROUND_SERIES_LAST_START` the worker opens no more rounds of the series and
  finishes the open ones.
- [ ] The jury round goes from the request to payouts, and its refunds arrive within 2 minutes after the end (target,
  not measured yet).
- [ ] The log and `/api/health` contain no keys, signatures or unrevealed forecasts.
