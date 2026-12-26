# Court market deal

Runs one `CourtMarket` deal step by step. The rules are in [`docs/specs/court-market.md`](../../../docs/specs/court-market.md).

| File | Contents |
| --- | --- |
| `deal.sh` | The command to run. Without arguments it lists the steps |
| `CourtDeal.s.sol` | Foundry script with the steps, their checks and the transactions |
| `upload.mjs` | Pays for and uploads a file to IPFS |
| `check-case-file.mjs` | Checks the fields of a question or an evidence file |
| `question.example.json` | Example of a question file. The block number and the time are chosen again for every deal |
| `evidence.example.json` | Example of an evidence file. Fill in the `<placeholders>`. `fileURI` with an `/ipfs/` link may be added for an attachment |

Foundry 1.11.0 is needed, the version CI uses: `foundryup --install 1.11.0`. Older versions may not have `--start-fresh`.

The wallets are read from `contracts/.env` of the main checkout: `SELLER_ADDRESS`, `SELLER_PRIVATE_KEY`, `BUYER_ADDRESS`, `BUYER_PRIVATE_KEY`, and optionally `GNOSIS_RPC_URL` and `CHIADO_RPC_URL`. The key is never printed and must match its address.

The addresses and the salt of the current offer are saved next to it in `.env.court-<network>`, which git ignores. Before a new offer or a new market the old file is copied to `.env.court-<network>.<date>`; to use a copy, set `STATE_FILE=<path>`. **Do not delete this file while a deal is open:** without the salt the seller cannot answer and loses the collateral.

## Rehearsal on Chiado

It uses a test token and a practice court whose ruling we choose. Both wallets need test xDAI from the [faucet](https://faucet.gnosischain.com/?chain=chiado). Run the commands in this folder.

```bash
./deal.sh chiado practice && ./deal.sh chiado deploy && ./deal.sh chiado offer /ipfs/rehearsal 8000 1 3 5 && ./deal.sh chiado buy
```

Five minutes after the offer, and within the next 15:

```bash
./deal.sh chiado answer yes && ./deal.sh chiado dispute && ./deal.sh chiado ruling 2 && ./deal.sh chiado claim && ./deal.sh chiado status
```

## Gnosis

The same steps with real money, without `practice` and `ruling`: the jurors decide. Every step shows what it does and asks before sending. `court-step` moves the case forward when the Kleros service does not.

After `deploy`, publish the source code on Sourcify so that buyers and jurors can read it, and record the address in `shared/court-deployments.json`, never in `shared/src/deployments.json`:

```bash
./deal.sh gnosis verify
```

Prepare the evidence files before the windows open: write them like `evidence.example.json`, upload each with `upload` and keep the links. A file is checked before the upload and again by its link.

The court is upgradeable. `deploy`, `offer` and `buy` stop if its code is not the reviewed one. `answer`, `dispute` and `claim` only warn, because they have deadlines or return money.

`offer` names the wallet at `BUYER_ADDRESS` as the buyer, and only it can buy.

`claim` pays everything that is due. `claim buyer`, `claim seller usdc` or `claim both xdai` pay only a part, for a side that cannot receive one of the coins.

Anyone may trigger a payout, and the money always goes to the participants of the deal. `claim seller` is signed by the seller's wallet, `claim buyer` and a plain `claim` by the buyer's. If the wallet file has no private key for that wallet, the other one signs, so one key is enough. Both addresses are still needed.

`status` shows the seller and the buyer of the deal. A wallet in `contracts/.env` that is not in this deal is shown separately.

`cancel` only withdraws the offer. Run `claim` after it to return the deposits to the seller. Do it before the next offer, or reach the old deal with `DEAL=<id>`.

The script works only with the current `CourtMarket`. It stops at a market of the earlier version, where the offer did not name the buyer; for that one use the script from commit `dffc409`. `verify` makes the same check before it contacts the explorer.

If a step fails or is not confirmed, run `status` first. A step that did not happen can be repeated.

## Local regression checks

`contracts/test/court/deal.test.mjs` runs this script on local Anvil nodes with disposable wallets and sends nothing outside.
CI runs it too. From `contracts/`:

```bash
node --test test/court/deal.test.mjs
```

It checks that:

- the seller gets the deposits of a cancelled offer back without the buyer's key, one coin at a time;
- each `claim` is signed by the wallet described above and waits for a pending transaction of that wallet;
- `status` and `claim` show the participants of the deal after another buyer was configured;
- `verify` sends the current market to the explorer once, and never a market of another version.
