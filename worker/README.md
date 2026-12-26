# youknow worker

The background process that runs the market. So far it copies the events of the market contract into the database,
collects prices, opens and settles rounds, submits signed payments, reveals forecasts, and sends refunds and payouts.

Run from the repository root, with Node 26:

```sh
pnpm install
cp worker/.env.example worker/.env
pnpm dev:worker
```

## What it does

- **Eight loops**: `events`, `prices`, `payments`, `problems`, `balances`, `organizer`, `relayer`, `reveal-watch`, listed in
  `src/composition/loops.ts`. `organizer` and `relayer` send transactions. They, `reveal-watch` and `balances`, which
  warns before a wallet runs out of ETH, run only with wallet keys and a `current` market. A failing loop is
  logged and tried again after a growing pause, up to 30 seconds. The others continue.
- **Reading events** from every market in `shared/src/deployments.json`, every 10 seconds. See [worker-events.md](../docs/specs/worker-events.md).
- **Prices.** Gets the signed Pyth prices for the start and the end of every open round and stores them. See
  [worker.md](../docs/specs/worker.md), section 3.
- **Rounds.** Settles every round that has ended, on every market in the list, and opens the hourly series on the
  `current` one when it is switched on. Also opens the rounds that a person asks for with `request-round`.
- **Reveal.** Sends the stored forecast of every entry from the relayer wallet as soon as its round is settled.
  `reveal-watch` reports the sold entries that are at risk, whatever the relayer is busy with.
- **Refunds and payouts.** Sends the money to every buyer and seller as soon as the contract allows it.
- **Marking.** Gives the worst score to an entry that nobody has revealed in time, also when nobody has bought it.
- **Voiding.** Only when a round can never be settled, checked again after the void delay. See section 3 there.
- **Check at the start.** It exits if the node serves another chain or the `current` market in
  `shared/src/deployments.json` has no contract. Any other market without a contract is logged and looked for every
  30 seconds, in a loop `deployments` that runs only then. If the node does not answer, the worker waits. It also exits if the `current` market has other `usdc`, `priceSource`, `organizer` or
  `relayer` addresses than `shared/` and the two keys: this catches keys in each other's place. While the list is empty, it contacts no node.
- **Settings** are checked at the start. If something is wrong, the worker names every wrong variable and exits.
- **One worker at a time.** It holds a lease in the table `worker_status` and renews it every 5 seconds. A second worker
  waits until the first one stops, or has not renewed for 30 seconds. A worker that loses
  the lease, or cannot renew it for 25 seconds, exits with code 1.
- **Problems.** What the worker cannot solve alone is a row in `worker_problems` and a line in the log, once when it
  appears and once when it is gone. The codes and what to do are in
  [section 10 of the specification](../docs/specs/worker.md#10-health-and-problems).
- **Heartbeat.** Each loop writes the time of its last completed step to `worker_status`.
- **Transaction queue**, `src/features/transactions/`: the only way to send from a wallet. It saves the signed bytes
  before it broadcasts them, sends one transaction at a time and raises the fee of one that is not mined. The rules are
  in [section 4 of the specification](../docs/specs/worker.md#4-transactions).
- **Signed payments**, `src/features/payments/`: the `relayer` loop submits payments that the site has accepted. The
  `payments` loop ends the ones that are late and finds the ones that somebody else has submitted to USDC. The rules are
  in [section 5 of the specification](../docs/specs/worker.md#5-signed-payments).
- **Stopping.** On `SIGTERM` or `SIGINT` it starts no new steps, waits up to 25 seconds for those in flight, releases the
  lease and exits.
- **Log**: one JSON object per line on stdout. Keys from the secret variables are cut out, also the key inside a node address.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `SQLITE_PATH` | none, required | The same file as the site |
| `BASE_SEPOLIA_RPC_URL` | `https://sepolia.base.org` | The node. A paid address has a key inside |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `ORGANIZER_PRIVATE_KEY`, `RELAYER_PRIVATE_KEY` | none | Two different wallets. Set both, or neither: then the worker sends no transactions |
| `PYTH_API_KEY` | none | The key of Hermes, the Pyth price server. Without it the worker gets no prices |
| `ROUND_SERIES` | `off` | `hour` opens a round every hour. First pass a trial round on a new market |
| `ROUND_SERIES_LAST_START` | none | The last start of the series, with a time zone: `2026-12-27T10:00:00+07:00`. Required with `hour` |
| `MAX_FEE_GWEI` | `1` | The highest gas price the worker may offer. Above it the worker waits |

## Asking for a round

Only the worker may use the organizer wallet while it runs, so a person asks it for a round. Used for the round that the
jury watches and for a trial round on a new market. In `deploy/` on the server:

```sh
docker compose exec worker node dist/commands.js request-round demo --delay 120
```

`demo` lasts 10 minutes, `hour` 55. `--market <address>` chooses another market from `shared/src/deployments.json`. The
command waits and prints the number of the round, or the reason why it was not opened. If it says that there is no answer
yet, look at the market before asking again: the round may exist.

## When the worker does not settle or reveal

First look at its log and restart it: it continues by itself. If a round stays unsettled, or a sold entry unrevealed
while its window runs out, a person can send the transaction. The contract accepts both from anyone, so use your own
wallet with a little ETH on Base Sepolia, never a key of the worker. The key is typed, not written into a file or the
command:

```sh
read -rs HELPER_PRIVATE_KEY && export HELPER_PRIVATE_KEY
docker compose run --rm --no-deps -e HELPER_PRIVATE_KEY worker node dist/commands.js settle 12
docker compose run --rm --no-deps -e HELPER_PRIVATE_KEY worker node dist/commands.js reveal 34
unset HELPER_PRIVATE_KEY
```

`settle` takes the number of the round, `reveal` the number of the entry. They work while the worker runs and while it is
stopped, make the same checks as the worker, print no forecast and can be repeated: the contract accepts each only once.
`--market <address>` chooses another market.

## Commands

Run these in `worker/`.

```sh
pnpm check       # oxfmt and oxlint (check:fix to apply)
pnpm typecheck
pnpm test        # builds first: one test runs the built file
pnpm validate    # all of the above, as in CI
pnpm test:chain  # tests against a local Anvil node; CI runs them in their own job
```

`test:chain` needs [Foundry](https://getfoundry.sh) and a compiled contract. Before the first run and after a change to
the contract:

```sh
git submodule update --init --recursive
(cd contracts && forge build)
```

The image is built from the repository root, because it needs `shared/`: `docker build -f worker/Dockerfile .`

## Made before the hackathon

The tooling setup, the logger and the polling loop started from `latest-node-boilerplate`, a generic private template
that a team member wrote before the hackathon. It has no product logic.
