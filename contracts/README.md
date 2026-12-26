# Contracts

Smart contracts of the forecast market, built with [Foundry](https://book.getfoundry.sh/). The rules they implement are in [`docs/specs/contract.md`](../docs/specs/contract.md).

## Layout

| Path | Contents |
| --- | --- |
| `src/YouKnowMarket.sol` | The market: rounds, commits, purchases, signed payments, settlement, reveal and payouts |
| `src/interfaces/IYouKnowMarket.sol` | Full market interface the app builds against |
| `src/interfaces/IYouKnowMarketTypes.sol` | Structs, events and errors of the market |
| `src/interfaces/IPriceSource.sol` | Boundary between the market and the price oracle |
| `src/PythPriceSource.sol` | Reads prices at a given second from Pyth |
| `src/interfaces/IPyth.sol` | The part of the Pyth contract the price source uses |
| `src/interfaces/IERC3009.sol` | The part of USDC's signed-transfer interface the market uses |
| `src/libraries/ForecastScore.sol` | Forecast score and the split of one copy's price |
| `src/court/CourtMarket.sol` | Separate market for yes-or-no questions, with disputes in a Kleros court on Gnosis. Rules: [`docs/specs/court-market.md`](../docs/specs/court-market.md) |
| `src/court/CourtCases.sol` | Opens Kleros cases and stores the rulings |
| `script/Deploy.s.sol` | Deploys the price source and the market to Base Sepolia |
| `script/record-deployment.mjs` | Writes a finished deployment to `shared/src/deployments.json` |
| `script/court/` | Runs one court market deal step by step, see its [README](script/court/README.md). Deals on mainnet: Kleros cases [1159](../docs/court-cases/1159/README.md) and [1162](../docs/court-cases/1162/README.md) |
| `test/` | Tests |
| `lib/` | Dependencies, as git submodules |

The delivery stages are listed in section 13 of the specification.

## Build and test

Clone with `--recurse-submodules`, or run `git submodule update --init --recursive` in an existing clone.

```bash
forge build
```

```bash
forge test
```

The script that records a deployment has its own test:

```bash
node --test test/record-deployment.test.mjs
```

The script that runs a court market deal is tested on local Anvil nodes. It takes about a minute:

```bash
node --test test/court/deal.test.mjs
node --test test/court/buyer-agent.test.mjs   # the checks around the AI model, without the model
```

Signed payments and settlement are also tested against the real USDC and Pyth on a local fork of Base Sepolia, with real signed prices. Without the variable these tests are skipped:

```bash
BASE_SEPOLIA_RPC=https://sepolia.base.org forge test --match-contract ForkTest
```

The court market is also tested in the real Kleros court and with the real USDC.e on a local fork of Gnosis. Without the variable these tests are skipped:

```bash
GNOSIS_RPC_URL=https://gnosis-rpc.publicnode.com forge test --match-contract ForkTest
```

## Deploy to Base Sepolia

You need two different wallets. The organizer deploys the market and stays its organizer for good, and it needs test ETH. The relayer is the server's wallet that submits signed payments. Neither can be changed later.

Put the organizer's key into a Foundry keystore once. Foundry asks for the key and a password, and nothing is stored in this repository:

```bash
cast wallet import youknow-organizer --interactive
```

Name both addresses:

```bash
export ORGANIZER=0x... RELAYER=0x...
```

Run the script without `--broadcast` first. It sends nothing, checks the network and the addresses, and prints the relayer's balance and nonce: make sure they are the ones of the server's wallet. Then deploy:

```bash
forge script script/Deploy.s.sol --rpc-url https://sepolia.base.org --account youknow-organizer --sender $ORGANIZER --broadcast
```

Nothing is sent if the key is not the organizer's, the two wallets are the same or the chain is another one. A wrong key shows up only with `--broadcast`: `--sender` names the organizer, and Foundry then finds no key for it. Then record the deployment. This reads the market back from the network and adds it to `shared/src/deployments.json` as the current one:

```bash
node script/record-deployment.mjs --rpc-url https://sepolia.base.org
```

Commit `shared/src/deployments.json` together with `broadcast/Deploy.s.sol/84532/`. A run that failed also leaves a file there: do not commit it.

A local fork has the same chain id as the real network. In a rehearsal, pass `--out` with a copy of `deployments.json` to the record script, and delete the new files in `broadcast/Deploy.s.sol/84532/` afterwards: they look like a real deployment.
