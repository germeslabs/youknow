# Contracts

Smart contracts of the forecast market, built with [Foundry](https://book.getfoundry.sh/). The rules they implement are in [`docs/specs/contract.md`](../docs/specs/contract.md).

## Layout

| Path | Contents |
| --- | --- |
| `src/YouKnowMarket.sol` | The market: rounds, commits, purchases, settlement, reveal and payouts |
| `src/interfaces/IYouKnowMarket.sol` | Full market interface the app builds against |
| `src/interfaces/IYouKnowMarketTypes.sol` | Structs, events and errors of the market |
| `src/interfaces/IPriceSource.sol` | Boundary between the market and the price oracle |
| `src/libraries/ForecastScore.sol` | Forecast score and the split of one copy's price |
| `src/court/CourtMarket.sol` | Separate market for yes-or-no questions, with disputes in a Kleros court on Gnosis. Rules: [`docs/specs/court-market.md`](../docs/specs/court-market.md) |
| `src/court/CourtCases.sol` | Opens Kleros cases and stores the rulings |
| `script/court/` | Runs one court market deal step by step, see its [README](script/court/README.md). The first deal on mainnet: [Kleros case 1159](../docs/court-cases/1159/README.md) |
| `test/` | Tests |
| `lib/` | Dependencies, as git submodules |

Signed payments, the Pyth adapter and the deployment script are not written yet. The delivery stages are listed in section 13 of the specification.

## Build and test

Clone with `--recurse-submodules`, or run `git submodule update --init --recursive` in an existing clone.

```bash
forge build
```

```bash
forge test
```

The court market is also tested in the real Kleros court and with the real USDC.e on a local fork of Gnosis. Without the variable these tests are skipped:

```bash
GNOSIS_RPC_URL=https://gnosis-rpc.publicnode.com forge test --match-contract ForkTest
```
