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

After `deploy`, publish the source code so that buyers and jurors can read it, and record the address in `shared/court-deployments.json`, never in `shared/src/deployments.json`:

```bash
./deal.sh gnosis verify
```

Prepare the evidence files before the windows open: write them like `evidence.example.json`, upload each with `upload` and keep the links. A file is checked before the upload and again by its link.

The court is upgradeable. `deploy`, `offer` and `buy` stop if its code is not the reviewed one. `answer`, `dispute` and `claim` only warn, because they have deadlines or return money.

`offer` names the wallet at `BUYER_ADDRESS` as the buyer, and only it can buy.

`claim` pays everything that is due. `claim buyer`, `claim seller usdc` or `claim both xdai` pay only a part, for a side that cannot receive one of the coins.

`cancel` only withdraws the offer. Run `claim` after it to return the deposits to the seller. Do it before the next offer, or reach the old deal with `DEAL=<id>`.

The script works only with the current `CourtMarket`. It stops at a market of the earlier version, where the offer did not name the buyer; for that one use the script from commit `dffc409`.

If a step fails or is not confirmed, run `status` first. A step that did not happen can be repeated.

## Local regression checks

Use a fresh Anvil instance with chain ID 10200, funded disposable wallets and a separate state file.
Export `RPC_URL` for the local node, `ENV_FILE` for the disposable wallets and `STATE_FILE` for the temporary state.
Run `./deal.sh chiado practice` and `./deal.sh chiado deploy` once. Run the first two checks in order.

### Recover a cancelled offer with the seller's wallet

1. Run `./deal.sh chiado offer /ipfs/cancel 8000 1 3 5` and `./deal.sh chiado cancel`.
2. Point `ENV_FILE` at a copy of the wallet file with `BUYER_PRIVATE_KEY` removed. Keep both addresses.
3. Run `./deal.sh chiado claim seller usdc` and check `./deal.sh chiado status`.
   The seller should receive 1.6 USDC and the native reserve should still be unpaid.
4. Run `./deal.sh chiado claim seller xdai`. The seller should receive the reserve.
   Both transactions should use the seller's wallet and leave the buyer's nonce unchanged.

### Inspect a deal after changing wallets

1. Point `ENV_FILE` back to the original disposable wallets. Run `./deal.sh chiado offer /ipfs/second 8000 1 3 5`
   and `./deal.sh chiado buy` with buyer A.
2. Leave the deal unanswered. Advance the local clock with
   `cast rpc --rpc-url "$RPC_URL" evm_increaseTime 3600` and `cast rpc --rpc-url "$RPC_URL" evm_mine`.
3. Run `./deal.sh chiado claim buyer usdc`. Buyer A should receive 2.6 USDC.
4. Switch the configured buyer to B and run `DEAL=2 ./deal.sh chiado status`.
   The paid amount should be associated with A and the original seller should still be shown.
   If B appears, label B separately as the configured wallet.

### Verify the market version before contacting the explorer

Use a local Gnosis fixture (chain ID 100) and stub `forge verify-contract` to record calls without
sending anything to the explorer. Run `./deal.sh gnosis verify` with each fixture's saved address.

- For the market from `dffc409`, expect a nonzero exit, guidance to use the earlier script and zero verification calls.
- For the current market, expect one verification call with the current address and constructor arguments.
