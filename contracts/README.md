# Contracts

Smart contracts of the forecast market, built with [Foundry](https://book.getfoundry.sh/). The rules they implement are in [`docs/specs/contract.md`](../docs/specs/contract.md).

## Layout

| Path | Contents |
| --- | --- |
| `src/YouKnowMarket.sol` | The market: rounds, commits, purchases, signed payments, settlement, reveal and payouts |
| `src/interfaces/IYouKnowMarket.sol` | Full market interface the app builds against |
| `src/interfaces/IYouKnowMarketTypes.sol` | Structs, events and errors of the market |
| `src/interfaces/IPriceSource.sol` | Boundary between the market and the price oracle |
| `src/interfaces/IERC3009.sol` | The part of USDC's signed-transfer interface the market uses |
| `src/libraries/ForecastScore.sol` | Forecast score and the split of one copy's price |
| `test/` | Tests |
| `lib/` | Dependencies, as git submodules |

The Pyth adapter and the deployment script are not written yet. The delivery stages are listed in section 13 of the specification.

## Build and test

Clone with `--recurse-submodules`, or run `git submodule update --init --recursive` in an existing clone.

```bash
forge build
```

```bash
forge test
```

Signed payments are also tested against the real USDC on a local fork of Base Sepolia. Without the variable these tests are skipped:

```bash
BASE_SEPOLIA_RPC=https://sepolia.base.org forge test --match-contract ForkTest
```
