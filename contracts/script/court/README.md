# Court market deal

Runs one `CourtMarket` deal step by step. The rules are in [`docs/specs/court-market.md`](../../../docs/specs/court-market.md).

| File | Contents |
| --- | --- |
| `deal.sh` | The command to run. Without arguments it lists the steps |
| `CourtDeal.s.sol` | Foundry script with the steps, their checks and the transactions |
| `upload.mjs` | Pays for and uploads a file to IPFS |
| `check-question.mjs` | Checks the fields of a question file before an offer on Gnosis |
| `question.example.json` | Example of a question file. The block number and the time are chosen again for every deal |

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

If a step fails or is not confirmed, run `status` first. A step that did not happen can be repeated.
