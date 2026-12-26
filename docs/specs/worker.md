# Worker

Status: approved as a draft. Built so far: the skeleton in [worker/](../../worker/README.md) with four empty loops, the
lease, the heartbeat and a clean stop. There are no contract calls, prices or transactions yet.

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
  web["web"] -->|payments, balance requests, forecasts| db
  chain -->|state| rules["What is missing?"]
  db --> rules
  hermes["Hermes (Pyth)"] -->|signed prices| rules
  rules --> org["Organizer queue"]
  rules --> rel["Relayer queue"]
  org -->|transactions| chain
  rel -->|transactions| chain
```

Four loops run in one process. A slow or failing one does not stop the others.

| Loop | Period (*proposed*) | Job |
| --- | --- | --- |
| Event reader | 3 seconds | Copies contract events into the database |
| Prices | 3 seconds | Gets the missing signed prices of every open round, however old the boundary is |
| Organizer sender | 3 seconds | Opens, settles, voids and marks |
| Relayer sender | 1 second | Submits payments, serves agent balances, reveals, sends refunds and payouts |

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

1. The first version runs one series: hourly rounds from the template `hour`, 55 minutes long, with ETH and SOL against
   the dollar, a reveal window of 1 hour and a void delay of 6 hours.
2. Rounds start on the hour, HH:00, and end at HH:55. The five minutes in between are for settlement.
3. The next round is opened when the current one starts. Sellers and buyers get about an hour, and exactly one round of
   the series is open for them until the last one starts.
4. If less than 10 minutes are left before the next hour, the worker skips it and opens the one after it (*proposed*).
5. Before opening a round of the series, the worker checks every deployment for a round with the same start and
   duration. If there is one, it opens nothing. A requested round (below) is checked the same way on its own deployment,
   and an existing round completes the request.
6. The series runs only on the deployment marked `current` in `shared/deployments.json`. All other steps run on every
   deployment in that list until its rounds are finished. Event reading and requests for agent balances go on there
   longer, see section 5.
7. The series is off by default and is switched on with `ROUND_SERIES=hour` in the worker's env file. A new deployment
   must not start opening rounds before a trial round has passed.
8. The last hourly round is 10:00 to 10:55 on Sunday, 27 December, Chiang Mai time (03:00 to 03:55 UTC). It is later
   than the submission at 08:00 because the demo needs a live round. The worker opens no round of the series that starts
   later than `ROUND_SERIES_LAST_START`. After that the worker keeps running: it finishes the open rounds and still
   opens requested ones.

**The jury round.** Only the organizer key can open a round, and only the worker may use that key while it runs. So a
person does not send the transaction. Instead, a command in the worker container adds a row to `round_requests`, and the
running worker opens the round. The command takes a template, the delay before the start and the deployment, `current`
by default. A new deployment gets its trial round this way before `current` moves to it. The template `demo` is 8
minutes long and starts 2 minutes after the request, with a reveal window of 10 minutes and a void delay of 1 hour. The
start is fixed when the request is added. If the start has already passed, the request fails and is not moved to a later
time.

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
the round was voided, every entry has a score. A claim that is `blocked` (below) counts as done. Finished rounds are not
checked again until the next start of the worker.

### Reveal

1. All entries with a submitted forecast are revealed, also those nobody bought. Otherwise they would get −160% in the
   rating. Sold entries go first.
2. A forecast belongs to an entry only if the deployment, `commitHash`, `roundId` and `seller` all match. The contract
   lets anyone commit a copied hash. Matching by hash alone could publish another seller's forecast before its round
   starts.
3. Before sending, the worker checks that the round is settled, computes the hash again, checks the number of
   probabilities and, last, simulates the call. If any check fails, nothing is broadcast. The simulation comes last
   because it already sends the forecast to the node.
4. If the server has no forecast for an entry, the worker cannot reveal it and reports a problem. The seller can still
   reveal it directly.
5. The seller's collateral depends on this step. A missed reveal window costs 1.6 of the price for every sold copy, even
   if the forecast was right.

### Refunds and payouts

1. They are sent as soon as the contract reports them as ready. Nobody has to ask.
2. One participant who cannot be paid, for example an address blocked by USDC, must not stop the others. After five
   failures that come from the contract or USDC, not from the node, the claim is marked `blocked` in memory and reported
   once. It is tried again after a restart.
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
3. Before storing, it checks what the contract will check: every feed is present, the price is positive, and
   `prev_publish_time < second <= publish_time <= second + 60`. The first of these times is in `parsed[].metadata`.
4. To settle, it asks the price source for `updateFee` of both sets and sends exactly the sum. The fee is small but not
   zero on Base Sepolia.
5. Redirects are refused, so that the key does not reach another host. The key never appears in logs or error texts.

| Hermes answers | Meaning | Worker |
| --- | --- | --- |
| 404 within 5 minutes after the boundary | Usually too recent | Retries every 3 seconds, after a minute every 15 |
| 404 later, or the first price is over 60 seconds late | The price may not exist. "Voiding" below decides | Reports `price_missing`, keeps retrying every 5 minutes |
| 401, 403 | The key is missing, expired or not allowed for this feed | Reports `pyth_key_rejected` at once, retries every minute |
| 429, 5xx, timeout | Limit or outage | Waits longer each time, up to a minute. Reports `pyth_unavailable` after 3 minutes |

Without a working key nobody can settle: the contract is open to everyone, but only Hermes gives out signed prices. A
short outage costs nothing, because old prices stay available and can be fetched later. The team saw this work for
prices 45 days old.

**Voiding.** After `end + voidDelay` anyone may void a round, including the side that is losing. Settling stays possible
until someone does. The worker always prefers to settle, and voids only when both are true:

- the void delay has passed;
- the round cannot be settled, and this was found out after the void delay had passed. An older answer does not count.

Only these findings mean that a round cannot be settled:

- Hermes answers 404 for a boundary with no stored prices, and at the same time returns a current price for every feed
  of the round. A 404 also means that a feed is not found or not available. If any current price is missing or more than
  a minute old, the worker does not void and reports `price_unclear`.
- Hermes returns the first price at the boundary, and it is more than 60 seconds late.
- Both sets were fetched again, and the simulation of `settleRound` with the new sets, even if they fail the check in
  rule 3, is rejected with `BadOraclePrice`, `ExpoMismatch` or Pyth's own `PriceFeedNotFoundWithinRange`. The last one
  counts only if both sets contain every feed of the round and were requested for exactly `start` and `end`, and every
  price in them has `prev_publish_time < second <= publish_time`. Pyth gives the same error for an incomplete answer or
  a price of another second, although the price exists.

Any other failure of `settleRound`, such as `BadOracleData`, `InsufficientFee` or another Pyth error, is reported as
`settlement_late` and goes to a person.

The worker never voids because of a rejected key, a limit, an outage or missing gas. Those can be repaired, and voiding
would take the compensation from buyers and the fee from sellers. A person decides.

## 4. Transactions

A transaction sent twice can open a second round, and one lost can cost a seller the collateral. This section is the
core of the worker.

### One queue per key

| Key | Sends | Needs |
| --- | --- | --- |
| Organizer: the wallet that deployed the contract | `openRound`, `settleRound`, `voidRound`, `markUnrevealed` | ETH for gas and the Pyth fee |
| Relayer: the operational wallet, fixed in the contract | Signed payments, `revealForecast`, `claimRefundFor`, `claimPayoutFor`, and for agent balances `depositWithAuthorization`, `setDailyLimitWithSignature`, `buyFromBalance`, `withdrawFor` | ETH for gas. Holds no USDC |

The two queues are independent, so settlement does not wait for payments. Within a queue only one transaction is in
flight.

Order in the relayer queue:

1. reveals with less than a quarter of their window left (*proposed*);
2. stop requests of balance owners: a limit of 0 and a withdrawal of the whole balance;
3. commits and purchases, from a wallet or from a balance, the nearest round start first;
4. deposits, other limits and other withdrawals, the oldest first;
5. other reveals;
6. refunds and payouts.

Order in the organizer queue: settle, void, open, mark.

### Sending

1. Simulate the call and estimate its gas. If the contract answers that the work is already done, stop here. The gas
   limit is the estimate plus a quarter.
2. Set the fees: twice the current base fee plus the priority fee, but never above `MAX_FEE_GWEI`. If the current price
   itself is above that limit, send nothing, report `gas_price_high` and try again later.
3. Check that the balance covers the most the transaction can cost, including the fee Base charges for publishing its
   data. If not, report `gas_empty` and send nothing.
4. Choose the nonce, sign, and store the row in `transactions`: wallet, nonce, hash, signed bytes and an action key such
   as `open:<market>:<start>:<duration>`. The same database transaction checks that this worker still holds the lease
   and that the wallet has no other open nonce. If either check fails, nothing is stored or broadcast. The lease is
   checked in the same way when another attempt is stored and when rows are closed.
5. Only then broadcast the stored bytes.
6. Wait for the receipt. If it is a success, close the row. If the transaction reverted, the nonce is used: close the
   row as failed and read the state again.
7. No receipt after 30 seconds: broadcast the same bytes again. After 60 seconds sign the same call with the same nonce
   and gas limit and with higher fees, store it as another attempt and broadcast it. Each fee is the larger of 20% more
   and a fresh calculation by rule 2, and never above `MAX_FEE_GWEI`. Do this only while the node answers with a fresh
   block and the nonce is unused, and at most five times since this process started: the stored attempts do not count,
   so a restart allows five more. Then only repeat the last attempt and report `transaction_stuck`.
8. Any attempt may be the one that is mined, so look for the receipts of all of them.

Storing before broadcasting is what makes a restart safe. A lost answer from the node says nothing about the
transaction, and the row tells the next process exactly what may already be on the way. A repeat with the same nonce can
never be executed twice.

`openRound` needs this most: the contract does not reject a second round with the same start. While an `open:` row is
not closed, the worker opens nothing else.

**One step of a sender** either moves the open transaction forward or starts a new one. It waits for a receipt for up to
10 seconds and then returns; the next step continues from the database, and so does a restart. All requests of a step
share one deadline of 22 seconds. After it the step fails and does nothing more, so it stays within its 25 seconds.

**What the queue does not know.** It takes an action from the code of rounds, payments or payouts: the action key, the
call, the value, and the contract errors that mean "already done". That code may also change its own rows in the two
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
   minute.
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
   broadcast their stored bytes again and report `transaction_dropped`. If that nonce was `superseded` or is not in the
   table, there is nothing safe to repeat, because the action may have been sent again with a later nonce: report
   `foreign_transaction`, send nothing and leave it to a person.

### Failures

1. Retry delays grow from 5 seconds to 5 minutes. For settlement, reveals, payments and requests of balance owners they
   stop growing at 15 seconds.
2. A delayed action does not block the queue: the sender takes the next one.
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
| `done` | The contract has the entry or the purchase. `entryId` and `txHash` are filled in. For a deposit see below |
| `failed` | It will not become an entry or a purchase. `reason` says why |

1. A payment is unique by chain, `from` and `nonce` of the authorization. The same signature sent again returns the same
   row.
2. Before it sends a `queued` payment, the worker checks that the round has not started, `validBefore` has not passed
   and is not later than the round start, and for a new entry that the database holds a matching forecast. It computes
   the hash again from the stored forecast and the payment's own `round_id` and `from_address`, compares it with the
   payment's `commit_hash`, and checks that the number of probabilities equals the number of assets in the round. If
   something does not match, nothing is sent and the payment becomes `failed`. Otherwise the entry could be sold but
   never revealed, and the seller would lose the collateral. The round is read at a fresh block, as in rule 4. Status 0
   means that the node does not know the round yet: the worker tries again and does not fail the payment. A `sent`
   payment is not checked this way: it follows section 4 until its nonce is used, even after the round has started.
3. Before every attempt it asks the contract about `accounted(from, nonce)`. If it is true, the authorization was
   already used, and the worker looks for the result at the same block: an entry of this seller in the round with the
   same `commitHash`, or a purchase by this buyer. Found means `done`. Not found means that the money was returned:
   `failed`, reason `returned`. This also covers a database restored from an older copy.
4. This rule is for a `queued` payment. One rejection is not final. A node that is behind can answer `UnknownEntry` or
   report too little money for a valid payment. After a named contract error or a USDC error the worker waits 5 seconds
   (*proposed*) and simulates again on a fresh block: later than the first one, not older than any block the worker has
   seen, and at most 10 seconds behind the server clock (*proposed*). At that same block it first reads `accounted`
   again. If it is true, rule 3 applies. Otherwise the payment becomes `failed` only if this simulation is rejected too.
   Meanwhile other payments go on. Node errors and timeouts are not rejections, and the worker tries again. A `sent`
   payment never becomes `failed` because of a rejected simulation: an earlier attempt may still be mined. Its nonce
   must be used first. After a revert or `superseded` the worker reads `accounted`. If it is true, rule 3 applies. If it
   is false, the payment goes back to `queued`, but after three reverts (*proposed*) it becomes `failed`, reason
   `reverted`: a payment that passes the simulation and reverts on chain would otherwise burn the relayer's gas until
   the round starts.
5. A payment nobody could submit in time becomes `failed` when `validBefore` has passed. For a `sent` payment,
   `accounted` must also be false at a block after that moment. No answer from the node never means `failed`. This rule
   does not wait for the nonce to be used. The row in `transactions` stays open and is finished as in section 4, and a
   revert after that moment does not change the payment.
6. The row in `transactions` and the state of its payment change in one database transaction, when the bytes are stored
   and when the result is known.
7. A rejected payment takes no money. But until `validBefore` anyone who has the authorization can submit it to USDC
   directly, even if the worker never broadcast it. So the worker checks every failed payment once more, at a block
   after `validBefore`. If `accounted` is true, rule 3 applies. If USDC has used the authorization and the contract has
   not accounted it, the reason becomes `intercepted` and a person is called. USDC does not tell a used authorization
   from a cancelled one, so the person first checks the transaction as [contract.md](contract.md) requires, and only
   then returns the money with `returnIntercepted`.
8. *Proposed:* `web` accepts no new payments and no purchases from balances while the worker has been silent for a
   minute, or `payments_paused` or `no_wallet_keys` is open. With `payments_paused` or `no_wallet_keys` it also accepts
   no limits above 0 and no partial withdrawals. A pause, a limit of 0 and a withdrawal of the whole balance are
   accepted in all these cases.

### Agent balances

*Proposed.* An owner keeps USDC in the market contract, and their agent spends it within a daily limit. The rules of the
balance are under "Agent balances" in [contract.md](contract.md). The contract enforces the limit, so the worker never
has to decide whether a purchase is allowed. The first version of the contract does not have agent balances:
`agentBalances` in `shared/deployments.json` says whether a deployment has them. Where it is false or missing, `web`
accepts no deposits and no requests for balances, and the worker sends none. `web` checks that the agent belongs to the
owner. The worker cannot check that.

**Deposits** are signed payments. They are rows in `payments` with the kind `deposit`, and the rules above apply, with
these differences:

- The owner signs USDC's `ReceiveWithAuthorization`, not `TransferWithAuthorization`. Only the market can submit it, so
  a deposit cannot be intercepted, and the check for `intercepted` in rule 7 is not needed. `web` rejects a deposit with
  a zero nonce, because the event of a direct `deposit` carries zero.
- There is no round and no forecast to check. `validBefore` must not have passed, and `web` rejects a deposit that
  expires more than 10 minutes ahead.
- The relayer pays the gas, so `web` accepts a deposit of at least 1 USDC, at most 20 a day from one owner, and none
  while 20 deposits of all owners together are `queued`.
- A deposit becomes `failed` because of time only when `accounted` is false at a block after `validBefore`, also if it
  was never sent.
- When `accounted(from, nonce)` is already true, the worker looks for `BalanceDeposited` with this owner and nonce.
  Found means `done`. Not found means that the owner used the nonce for another payment: `failed`, reason `nonce_used`.
  It decides only after event reading has passed the block in which it read `accounted`.

**Everything else** that an owner or an agent asks for is a row in `balance_requests`. `web` adds it as `queued`. The
states have the same names as for payments, and rules 4 and 6 above apply, with two differences. Where rule 4 reads
`accounted`, a request repeats its own check from the table below. A `sent` request that reverted or was `superseded`
follows rules 4 and 5 below, not rule 4 above. A `sent` request is closed only by a receipt or as `superseded`, never by
time. `web` accepts a limit, a withdrawal, a pause and a disconnection only from the signed-in owner, never from the
agent. An owner has one agent at a time. Another one is connected after the first is disconnected and its withdrawal is
closed, and the owner signs a new limit for it. `web` accepts no purchases of the new agent until that limit is `done`.

| Kind | Call | Before every attempt | `done` means | It becomes `failed` without a transaction |
| --- | --- | --- | --- | --- |
| `limit` | `setDailyLimitWithSignature` | `limitNonceOf(owner)` equals the signed nonce | The signed limit was set with the signed nonce | The deadline has passed, or another change used the nonce |
| `buy` | `buyFromBalance` | `purchaseOf(entryId, owner)` is `None` | The owner has the copy, bought from the balance | The round has started, or the owner already has this copy from the wallet |
| `withdraw` | `withdrawFor` | Nothing on the contract shows a repeat, see rule 4 | The transaction succeeded, or the whole balance was asked for and it was zero | It is `queued` for more than 10 minutes by the server clock |

1. **A changed limit nonce** means that somebody already submitted the signature or the owner made another change. The
   worker looks for `DailyLimitSet` with this owner and nonce. The same limit means `done`, another one means `failed`,
   reason `replaced`. It decides only after event reading has passed the block in which it read the nonce.
2. **A copy that is already bought** means `done` when `boughtFromBalance` is true, for example after a restart.
   Otherwise the owner bought it from the wallet: `failed`, reason `already_bought`.
3. **A rejection is final** once it is confirmed on a fresh block, as in rule 4 of payments: `DailyLimitExceeded`,
   `InsufficientBalance`, `SoldOut` and other named errors. The agent sees the reason and can ask again. Before a
   `limit` or a `buy` becomes `failed` for any reason, the worker applies rule 1 or 2 on a fresh block. The contract
   reports a passed deadline or a started round first, and that error would hide a request that has already succeeded.
4. **A withdrawal has no protection against a repeat in the contract.** A second call takes more money out of the
   agent's budget. The money still goes to its owner, but the agent is left without it. So one request is sent once:
   - Its attempts repeat only with the same nonce, as in section 4.
   - When the row is closed as `superseded`, the request becomes `failed`, reason `unknown`, and is never sent again.
     The owner looks at the balance and asks again if needed.
   - A request that was not sent within 10 minutes becomes `failed`, reason `expired`. The site shows the balance that
     is left and offers the withdrawal again. This also stops requests that come back with an older copy of the
     database. Only a copy younger than 10 minutes can repeat one, and that money still reaches the owner.
   - A client that lost the answer repeats the request with the same `request_key` and gets the same row back.
5. **A transaction that reverted** changed nothing. The request becomes `failed` with the contract's reason, after rules
   1 and 2, and is never sent again. A `buy` closed as `superseded` without a copy becomes `failed` too, reason
   `unknown`: its agent may have been paused in the meantime. A `limit` closed as `superseded` with an unchanged nonce
   goes back to `queued` and is sent again until its deadline, because it can take effect only once.
6. **A pause** works at once and needs no signature. `web` stops accepting purchases of this agent and changes its
   `queued` ones to `failed`, reason `paused`. It checks the pause and adds a purchase in one database transaction. A
   purchase that is already `sent` cannot be stopped. An owner who does not want to rely on the server signs a limit of
   0.
7. **Disconnecting an agent** is a pause and one `withdraw` with an empty `amount`, which means the whole balance. If
   one is already `queued`, it is used. Every withdrawal of the whole balance, with or without a disconnection, also
   stops the owner's deposits: `web` changes the `queued` ones to `failed`, reason `withdrawn`, in the same database
   transaction, and the withdrawal waits until none is `sent`. A `sent` deposit that would go back to `queued` while
   such a withdrawal is open becomes `failed` with the same reason. While such a withdrawal is `queued` or `sent`, `web`
   accepts no deposit from this owner and checks that in the database transaction that would add it. The worker reads
   `agentBalanceOf(owner)` right before signing. Refunds of copies that the agent had already bought come to the balance
   later. The owner takes them back with another `withdraw` or leaves them to the next agent.
8. **A row that `web` has closed is never sent.** The worker changes a request or a deposit from `queued` to `sent` in
   the same database transaction that stores the signed bytes, and only if the row is still `queued`. For a `buy` it
   checks rule 9 in that transaction too.
9. **The owner's changes come before the agent's purchases.** A `buy` waits while its owner has a `limit`, a `withdraw`
   or a deposit that is `queued` or `sent`, also when that one waits for a retry.
10. **Refunds** need no change: `claimRefundFor` puts the money of such a copy back into the balance.
11. **Old deployments.** Requests are served on every deployment that has agent balances, also after its rounds are
    finished: a balance does not move to a new contract. Once `current` has moved, `web` accepts no deposits and
    purchases from a balance for the old deployment, only withdrawals and limits. Rounds that have not started there yet
    can still be bought from the wallet. The contract accepts `withdrawFor` only from its own relayer, so a new
    deployment keeps the same relayer. If the relayer has to change, for example because its key leaked, owners take
    their money from the old contract with `withdraw` and need a little ETH for it.

**What `web` accepts** (*proposed*). The relayer pays for limits and withdrawals, so they are bounded, but nothing here
may keep an owner from stopping the agent or taking the money back.

- All owners together send at most 5 limits above 0 and partial withdrawals a minute.
- An owner has at most one `queued` limit and one `queued` withdrawal. A new limit replaces a `queued` one, and a
  withdrawal of the whole balance replaces a `queued` smaller one. The old request becomes `failed`, reason `replaced`.
  A withdrawal can also wait behind a `sent` one.
- While a limit is `sent`, a new one is rejected, because its nonce is not known yet. The owner can pause at once and
  sign again a few seconds later.
- A limit above 0 needs a balance of at least 1 USDC or a checked deposit sent with it.
- The deadline of every limit, also of 0, is at most 10 minutes ahead.
- One owner sends at most 20 limits above 0 and partial withdrawals a day.
- A limit of 0 is accepted whenever the limit on the contract is above 0 or another limit is `queued`, except while a
  limit is `sent`, as above. A withdrawal of the whole balance is always accepted when the balance is above zero, a
  deposit is `queued` or `sent`, or an agent is being disconnected. Neither counts towards these caps. Known limit:
  somebody with many wallets can fill the queue with stop requests, but each one costs them a transaction of their own
  or a counted request. `gas_low` shows it early. They can also use up the caps shared by all owners, which delays
  deposits, limits above 0 and partial withdrawals of others, but not their stop requests.
- There is at most one open `buy` per owner and entry, and none for a copy the owner already has.

## 6. Reading events

The public node `https://sepolia.base.org` returns events for at most 200 blocks per request, which is 40 seconds.
Measured on 25 and 26 December.

1. Each deployment has its own cursor: the last block whose events are stored. The first read starts at its
   `deployBlock`.
2. Each step reads the latest block number, then requests events from the block after the cursor to that block, 200
   blocks at a time. The end of a range is always a number. The node then answers with an error if it has not seen that
   block, instead of a shorter list.
3. Events and the new cursor are saved in one database transaction. An event is unique by chain, transaction hash and
   log index.
4. Every minute the worker reads the last 1,500 blocks (5 minutes) again and replaces the stored events of that range,
   in one transaction and only after all requests succeeded. This corrects a reorganized chain. On 26 December the
   `safe` block was 27 to 129 seconds behind the latest one. On start, each cursor moves back by the same 1,500 blocks.
5. After a stop, the worker catches up with up to 5 requests at a time. A day of history is about 2,160 requests. In a
   test, 1,350 requests took 38 seconds.
6. On errors and limits it waits longer each time, up to 30 seconds, and keeps the cursor where it was.
7. The event time is `blockTimestamp`, which comes with each event. Asking for the block separately is not needed.
8. Several contract reads go into one request through Multicall3.
9. Deleting the `events` and `cursors` rows is safe: the worker builds them again from the chain.

If the latest block is more than a minute older than the server clock, the node is stuck. The worker reports
`rpc_behind` and opens no rounds until it recovers.

## 7. Gas

On 26 December the gas price was 0.006 gwei. Gas per call is an estimate based on a similar contract: about 270,000 for
a commit, 290,000 for a settlement and 50,000 to 175,000 for the other calls. It must be measured again on the deployed
contract. By this estimate a round with four entries and four purchases costs the relayer roughly 0.00002 ETH. The price
can rise at any time, so the limits below leave a wide margin.

| Balance (*proposed*) | What happens |
| --- | --- |
| Below 0.002 ETH on either wallet | `gas_low`: a person tops it up |
| Relayer below 0.0005 ETH | `payments_paused`: the worker sends only reveals, refunds, payouts, limits of 0 and withdrawals of the whole balance, and `web` accepts no payments and, of the requests, only pauses, limits of 0 and withdrawals of the whole balance |
| Not enough for the next transaction | `gas_empty`: the worker keeps checking and continues by itself after a top-up |

Payments stop first because a payment that was not accepted costs nobody anything, while a missed reveal costs the
seller the collateral. A limit of 0 and a withdrawal of the whole balance continue, because an owner must always be able
to stop the agent and take the money back.

## 8. Start and stop

**Before the first transaction** the worker checks the following. It exits with a clear message if something is wrong,
and keeps trying if the node does not answer:

- the node reports chain 84532;
- both wallet keys are set and valid, or neither is;
- on the current deployment `organizer()` and `relayer()` equal the addresses of its two keys, the two differ, and
  `usdc()` and `priceSource()` match `shared/deployments.json`;
- if `ROUND_SERIES=hour`, `ROUND_SERIES_LAST_START` is a valid time with a time zone;
- the database can be written.

An older deployment whose `relayer()` is another wallet is reported as `relayer_changed`. The worker starts and sends
there only what the contract accepts from anyone: reveals, refunds, payouts and signed limits. `web` accepts no signed
payments, purchases from a balance or withdrawals for it and tells owners to call `withdraw`.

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
| `payments` | A signed payment and its state | chain, `from`, `nonce` | `web` adds it, the worker changes it. `web` may also fail a `queued` deposit |
| `balance_requests` | A limit, a purchase or a withdrawal for an agent balance, and its state | Request id. Chain, market, `owner`, `kind` and `request_key` are unique too | `web` adds it, the worker changes it. `web` may also fail a `queued` request |
| `events` | A contract event with its data as JSON | chain, transaction hash, log index | Worker |
| `cursors` | The last stored block of a deployment | chain, market | Worker |
| `price_updates` | Signed prices for one boundary | chain, market, `roundId`, `start` or `end` | Worker |
| `transactions` | One signed attempt: wallet, nonce, hash, bytes, action key, state | chain, hash | Worker |
| `round_requests` | A round requested by a person | Request id | The command adds it, the worker changes it |
| `worker_status` | The lease, and the last completed step of each loop | Name | Worker |
| `worker_problems` | A problem: code, subject, since when, when it was resolved | Code and subject | Worker |

The columns that `web` and the worker must agree on (*proposed*):

- `payments`: `id` (random), `chain_id`, `market`, `kind` (`commit`, `buy` or `deposit`), `round_id`, `entry_id`,
  `commit_hash`, `price`, `collateral`, `amount`, `from_address`, `valid_after`, `valid_before`, `nonce`, `signature`,
  `state`, `reason`, `tx_hash`, `created_at`. `entry_id` is empty for a commit until it is `done`. `commit_hash` and
  `collateral` are empty for a purchase. `amount` is only for a deposit, which leaves the round, entry, hash, price and
  collateral empty.
- `balance_requests`: `id` (random), `request_key`, `chain_id`, `market`, `kind` (`limit`, `buy` or `withdraw`),
  `owner`, `agent_id`, `entry_id`, `amount`, `limit_nonce`, `deadline`, `signature`, `state`, `reason`, `tx_hash`,
  `created_at`. `request_key` is a random value chosen by the client. The same key with the same content returns the
  existing row, and with other content it is rejected. `amount` is the new limit or the sum to withdraw, empty for the
  whole balance. `agent_id` says which agent asked for a purchase.
- `envelopes`: `chain_id`, `market`, `commit_hash`, `round_id`, `seller`, `probs` (JSON), `salt`, `created_at`.
- `round_requests`: `id`, `chain_id`, `market`, `template`, `start`, `state` (`queued`, `done`, `failed`), `reason`,
  `round_id`.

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
2. Every network request has a timeout: 10 seconds for the node, 15 for Hermes.
3. `/api/health` reports the oldest of these times, how far event reading is behind, and the codes of open problems. It
   shows no addresses, keys or error texts, because it is public.
4. *Proposed:* the check on the host reads this answer and sends the message to the team's Telegram group, once when a
   problem appears and once when it is gone. The bot token stays out of the worker.
5. The container log has one line per transaction (action key, hash, result) and per problem. It never contains keys,
   signed bytes, payment or limit signatures, salts or unrevealed probabilities.

| Code | When | What a person does |
| --- | --- | --- |
| Worker silent | No completed step for 3 minutes | Look at the log, restart the worker |
| `settlement_late` | A round is not settled 10 minutes after its end | Look at the error in the log, run the `settle` command |
| `reveal_at_risk` | A sold entry is not revealed and half of the window has passed | Run the `reveal` command |
| `forecast_missing` | A sold entry has no matching forecast on the server | Ask the seller to reveal it |
| `pyth_key_rejected` | Hermes answers 401 or 403 | Put a new key into the env file, recreate the worker's container |
| `pyth_unavailable`, `price_missing` | Section 3 | Check Hermes. If the price does not exist, the round will be voided |
| `price_unclear` | The void delay has passed, and Hermes returns neither the old nor a current price | Check the feed ids and the key's access. If the price does not exist, call `voidRound` from another wallet: it is open to everyone |
| `gas_low`, `payments_paused`, `gas_empty` | Section 7 | Top up the wallet |
| `events_behind`, `rpc_behind` | More than a minute behind | Check the node, switch the URL |
| `payment_intercepted` | Section 5 | Check the transaction first. Only if the money arrived on the contract, stop the worker and call `returnIntercepted` |
| `transaction_stuck` | No attempt is mined after the last fee increase | Follow the steps in section 4 |
| `foreign_transaction` | Section 4 | Find who else uses the key |
| `relayer_changed` | Section 8 | Tell owners with a balance on the old deployment to set the limit to 0 and call `withdraw` |
| `transaction_dropped` | A mined transaction disappeared in a chain reorganization | Nothing at first: the worker sends it again. Look at the log if it stays open |
| `no_wallet_keys` | There is a current deployment, but both wallet keys are missing | Put the keys into the env file, recreate the container |
| `gas_price_high` | The gas price is above `MAX_FEE_GWEI` | Wait, or raise the limit and recreate the container |
| `action_failing`, `claim_blocked` | The same action keeps failing | Look at the log |

Nobody sends transactions from the worker's keys by hand while it runs. Two commands help in an emergency:
`settle <round>` and `reveal <entry>`. Both take the deployment, `current` by default. They run in the worker's image,
read the prices and the forecast from the database, or the prices from Hermes, and sign with a different wallet whose
key the person supplies. They print no forecast. The contract accepts both calls from anyone.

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
| `ROUND_SERIES` | `off` (default) or `hour`. To be added to the example env file with the code |
| `ROUND_SERIES_LAST_START` | Start of the last round of the series, with a time zone: `2026-12-27T10:00:00+07:00`. Required when the series is on |
| `MAX_FEE_GWEI` | The highest gas price the worker may offer, 1 by default. To be added to the example env file with the code |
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
8. Agent balances: deposits, limits, purchases and withdrawals. This step needs the second version of the contract and a
   specification of how `web` recognizes an owner and an agent, and so do the points about balances, limits, agents and
   withdrawals under "Done when".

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
- [ ] One request to buy from a balance, with the worker killed after the broadcast, gives one copy and one charge.
- [ ] One withdrawal, with the worker killed before and after the broadcast, pays once.
- [ ] A `queued` withdrawal older than 10 minutes is not sent, also after the database is restored from a copy.
- [ ] One deposit submitted twice adds to the balance once.
- [ ] A limit signature that somebody else submitted first ends as `done`, also when the worker looks after its
  deadline, and one replaced by another change ends as `failed`.
- [ ] A withdrawal request repeated with the same `request_key` after it is `done` pays nothing more.
- [ ] A purchase whose transaction reverted is not sent again.
- [ ] A purchase does not go out while a limit of the same owner waits for a retry.
- [ ] An owner with 20 requests on one day can still set the limit to 0 and withdraw the whole balance.
- [ ] After `current` has moved, a withdrawal from the old deployment still pays.
- [ ] A purchase above the daily limit fails with that reason, and the agent sees it.
- [ ] After a pause no `queued` purchase is sent.
- [ ] After an agent is disconnected, a `queued` deposit is not sent, and a `sent` one is withdrawn too.
- [ ] After an agent is disconnected in the middle of a round, the balance reaches the owner's wallet, and the later
  refund can be withdrawn too.
- [ ] A seller who disappears right after committing still gets the forecast revealed and the payout.
- [ ] A copied hash committed by another seller does not make the worker or the `reveal` command broadcast the original
  forecast.
- [ ] After the `events` and `cursors` rows are deleted, the site shows the same history again.
- [ ] With a wrong Pyth key a message arrives, and after the right key is set the round settles.
- [ ] A round whose old price gets a 404 is not voided while a feed has no current price, and is voided after the void
  delay when all have one.
- [ ] A round that is not settled or was voided never gets `markUnrevealed`.
- [ ] A forecast with a wrong number of probabilities is never submitted.
- [ ] On Anvil, the queue is interrupted before storing, after storing and after broadcasting `openRound`. Each time
  exactly one round exists after the restart.
- [ ] On Anvil, a transaction that is not mined gets a higher fee, at most five times and never above `MAX_FEE_GWEI`.
- [ ] On Anvil, a transaction sent from the same key by somebody else does not block the queue forever.
- [ ] On Anvil, a mined transaction that a reorganization drops is sent again, and a reverted one is closed.
- [ ] On Anvil, a restarted worker recovers from `transaction_stuck`.
- [ ] A worker that has lost the lease cannot store or broadcast a new transaction.
- [ ] Without wallet keys the worker reads events and sends nothing. With only one key it does not start.
- [ ] With a stuck relayer transaction, a restarted worker still settles rounds.
- [ ] A round is not voided when Hermes returns an incomplete set.
- [ ] A payment that someone else submits to USDC directly is reported as intercepted, also when the worker never
  broadcast it.
- [ ] A valid payment rejected once by a node that is behind still becomes an entry or a purchase.
- [ ] With the relayer below its limit no payments are sent, but reveals, payouts and withdrawals of the whole balance
  continue.
- [ ] A second worker started on the server sends nothing.
- [ ] An old round finishes on the old deployment after `current` has moved to a new one.
- [ ] After the round that starts at `ROUND_SERIES_LAST_START` the worker opens no more rounds of the series and
  finishes the open ones.
- [ ] The jury round goes from the request to payouts, and its refunds arrive within 2 minutes after the end (target,
  not measured yet).
- [ ] The log and `/api/health` contain no keys, signatures or unrevealed forecasts.
