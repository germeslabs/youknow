# Worker: reading events

Status: approved. Built. The market is deployed, but the worker has not read its events yet.

The event reader is one of the four loops of the worker. It copies the events of the market contract into the database,
where the site, the API and the MCP server read lists and history. The worker itself needs it for one thing: the list of
buyers to refund, which the contract does not return. Everything else about the worker is in [worker.md](worker.md), the
events themselves are in [contract.md](contract.md#7-events).

Decided by Alex on 26 December: the reader runs every 10 seconds, uses the public node, and writes delays to the log
only. Showing them in `/api/health` and in Telegram is step 5 of [worker.md](worker.md#13-first-version-and-later).

Out of scope: queries of the site, transactions, prices, the table `worker_problems`, and the court market.

## 1. What is read

1. All ten events of `YouKnowMarket`, from every deployment in `shared/src/deployments.json`, starting at its `deployBlock`.
2. While that list is empty, the worker runs, contacts no node and stores nothing.
3. Events are read with the ABI version named in the row of the deployment. A contract fix is a new deployment, and old
   rounds finish on the old one, whose events may look different.
4. An event that is not in the ABI is skipped, and every step that meets it logs an error. It means that the ABI does not
   match the contract. The cursor moves past the event, so after the ABI is corrected, delete the rows of this market in
   `events` and `cursors`: the worker reads the history again. Delete from both tables in one transaction. If the cursor
   goes first, the worker can save a part in between, and the events of that part are then deleted for good.

`shared/src/deployments.json` holds the address of the current market and a list. The contract deployment adds a row:

```json
{
  "current": "0x…",
  "deployments": [
    { "chainId": 84532, "market": "0x…", "abi": 1, "deployBlock": 1, "usdc": "0x…", "priceSource": "0x…" }
  ]
}
```

The ABI is `shared/src/abi/you-know-market-1.ts`, where the number is the version. A script generates the newest version
from the compiled `IYouKnowMarket`, and CI fails when it differs from the contract code. It is never edited by hand. When
the interface changes after a deployment, the change gets the next number and the old file stays as it is.

## 2. One step

For each deployment:

1. Read the latest block: its number and time.
2. Choose the first block to read. Usually it is the one after the cursor. On the first step after a start, and then
   once a minute, it is 1,500 blocks (5 minutes) earlier, so that the end of the history is read again. This counts as
   done, for each deployment, only when that part is saved. Until then every step starts 1,500 blocks back.
3. Read up to the latest block in parts of 1,500 blocks. One part is 8 requests of at most 200 blocks, sent together.
   The end of a request is always a number: the node then answers with an error if it has not seen that block.
4. Save each part in one database transaction, only after all its requests succeeded: delete the events of this
   deployment stored for these blocks and every other event of the transactions just read, insert the ones just read, move
   the cursor. A reorganization can move a transaction to a later block and change its log indexes. Its old rows would
   otherwise stay next to the new ones until the end is read again. The cursor never moves back. The transaction
   first checks that the cursor is still where this step left it. If not, somebody deleted the rows: nothing is saved, and
   the next step starts over.
5. Start no new part later than 9 seconds after the start of the step. The next step continues from the cursor. After
   that come at most a 10-second timeout and two writes for each deployment, which wait up to 1 second each for a locked
   database. These waits add up, so the step ends within 25 seconds with up to three deployments. Before a fourth one is
   added, shorten the 9 seconds or the wait.

Deployments are read at the same time, so a slow one does not use up the time of the others.

Reading the end again corrects a reorganized chain: events that are gone disappear, and events that moved get their new
block. On 26 December the `safe` block was 27 to 129 seconds behind the latest one, so 5 minutes leave a margin.

An event is unique by chain, transaction hash and log index. Reading the same blocks twice changes nothing, so a crash
at any moment is safe, and so is deleting all rows of `events` and `cursors` in one transaction: the worker reads the history again.

## 3. How often

| Value | Now | Where to change it |
| --- | --- | --- |
| Pause between steps | 10 seconds | `intervalMs` of the loop `events` in `worker/src/composition/loops.ts` |
| Reading the end again | Every minute, 1,500 blocks | Constants of the event reader |

**Revisit the 10 seconds** after the first trial round. An event reaches the database about 10 seconds after its block
at worst, plus the time of the requests. If that feels slow on the site or in the live demo, set 3 seconds. Nothing else
has to change: the load grows from about 20 to about 50 requests a minute for one deployment.

The pause does not delay settlement, reveals or payment states: they come from contract reads and receipts. Refunds wait
for it only when a purchase is not stored yet.

Measured on `https://sepolia.base.org` on 26 December: a request for 200 blocks takes about 0.1 seconds, a longer range is
rejected, and 400 requests, 8 at a time, took 7 seconds without an error. A day of history is about 2,160 requests.

## 4. Failures

1. Every request has a timeout of 10 seconds and is not repeated within a step.
2. After an error or a limit the cursor stays, and the error is logged.
3. When some deployments fail and others do not, the step is completed: the pause stays 10 seconds and the heartbeat is
   written. The failing one is tried in every step, and `events_behind` reports it after a minute.
4. When all deployments fail, the step fails: the loop waits longer each time, up to 30 seconds, and writes no heartbeat.
5. The latest block can be lower than the cursor, because different nodes stand behind one address. Such a node may also
   show a transaction in a block that no longer counts. Then nothing is read, stored or deleted in this step, and the end
   is read again as soon as a node has reached the cursor.
6. Before the first step the worker checks that the node reports the chain of the deployments and that every market
   address has code. It exits with a clear message if the chain is wrong or `current` has no code. Any other deployment
   without code is logged as an error and not read, so that it does not stop the work on the current one. The worker
   looks for its code again every 30 seconds, because a node that is behind may not show it yet. Once the code is there,
   all loops work on this deployment without a restart. If the node does not answer, the worker keeps trying.

Two problems are logged with their code, once when they appear and once when they are gone:

| Code | When |
| --- | --- |
| `rpc_behind` | The latest block is more than a minute older than the server clock |
| `events_behind` | Everything was last read up to a block that is now more than a minute old, or was never read to the end |

## 5. Tables

Defined in `shared/src/db/index.ts`. Only the worker writes to them.

`events`, unique by `chain_id`, `tx_hash`, `log_index`:

| Column | Meaning |
| --- | --- |
| `chain_id`, `market` | The deployment |
| `block_number`, `block_time` | Block and its time in seconds since 1970, as in the contract. The time comes with the event |
| `tx_hash`, `log_index` | Where the event is in the chain |
| `name` | For example `ForecastBought` |
| `round_id`, `entry_id` | Empty if the event has none |
| `account` | The seller, buyer or authorizer. Empty if the event has none |
| `data` | All arguments as JSON, by their names in the contract |

`cursors`, unique by `chain_id`, `market`:

| Column | Meaning |
| --- | --- |
| `block_number` | The last block whose events are stored |
| `caught_up_to` | Time of the latest block at the last moment when everything was read, in seconds. Empty until the first time, never moves back. The delay is the difference from now |

- Every integer inside `data`, and `round_id` and `entry_id`, is a decimal string. JavaScript loses precision above 2^53.
- Addresses and hashes are in lowercase.
- Sort by `block_number` and `log_index`, not by ids: as text, `10` comes before `9`.
- There are indexes for the events of a round, of an entry and of an account.
- `ForecastRevealed` holds probabilities and the salt. They are public by then, so storing them is safe.

## 6. Configuration

`BASE_SEPOLIA_RPC_URL` is the node, `https://sepolia.base.org` by default. A paid node is a change of this address.
An address with a key inside must not be set before the change that keeps every key out of the log is merged.

## 7. Tests

- With a fake node, in `pnpm validate`: the rules of sections 2 and 4.
- On Anvil, a local node from Foundry, with the real `YouKnowMarket` and a test token. Used only in tests, with their own
  command and CI job, because they need Foundry. The transaction queue uses the same setup.
- On Base Sepolia, by hand, after the contract is deployed.

## Done when

- [ ] On Anvil, a round, an entry and a purchase appear in `events` with the right arguments.
- [ ] On Anvil, after a chain reorganization the removed event disappears and the new one is stored.
- [ ] A worker killed during a long catch-up continues from the cursor, with no event missing or stored twice.
- [ ] After all rows of `events` and `cursors` are deleted, the same rows come back.
- [ ] When the rows are deleted in the middle of a step, the whole history still comes back.
- [ ] An error in one of the requests of a part changes neither the events nor the cursor.
- [ ] After a failed re-read the next step starts 1,500 blocks back again.
- [ ] An event that a reorganization moved to a later block is stored once, with the new block, also when its log index
  changed.
- [ ] With one failing deployment among several, the others are read, the failure is in the log and the heartbeat is written.
- [ ] A node that is behind the cursor changes nothing.
- [ ] With an empty list of deployments the worker starts and contacts no node.
- [ ] A wrong chain or a `current` address without code stops the worker with a clear message. Any other deployment without
  code does not.
- [ ] On Base Sepolia, the events of the first trial round match a block explorer.
