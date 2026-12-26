# Forecast market contract

Status: approved, except agent balances (section 10 and everything about them in the other sections), which are proposed.

The contract, `YouKnowMarket`, runs forecast rounds, holds buyers' payments, sellers' collateral and agent balances in USDC, scores revealed forecasts against oracle prices and pays both sides.

## 1. Scope

| Item | Value |
| --- | --- |
| Network | Base Sepolia, chain id 84532. Testnet only |
| Payment token | USDC, 6 decimals, `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| Oracle | Pyth, `0xA2aa501b19aff244D90cc15a4Cf739D2725B5729` |
| ETH/USD feed | `0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace` |
| SOL/USD feed | `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` |

Not in this version: paying a seller's collateral from an agent balance, protocol fee, compensation for a forecast that was sold but not delivered, a minimum history for the rating, an on-chain registry of contract versions.

## 2. Round lifecycle

1. The organizer creates a round: start, duration, basket of assets, reveal window, void delay.
2. **Before the start**, sellers commit a forecast hash with a price and collateral, and buyers buy copies. Buyers do not see the forecast yet.
3. **At the start**, commits and purchases close. The delivery server gives buyers the forecast, and they check it against the hash. This step is off-chain.
4. **After the end**, anyone settles the round with Pyth prices for the start and the end.
5. **During the reveal window**, anyone who knows a forecast reveals it. The contract checks the hash and stores the score.
6. Buyers and sellers are paid. An entry that is still unrevealed after the window gets the worst score.

If nobody settles a round, anyone can void it once `end + voidDelay` has passed. Everyone then gets their own money back.

The reveal window is counted from settlement, not from the end of the round, so late settlement does not take time away from the seller.

## 3. Forecast and score

A forecast is one probability per basket asset that its price at the end is higher than at the start. Probabilities are integers in basis points, in the order of the round's `assets`: `6200` is 62%. Below 50% means "more likely not higher".

**Benchmark.** `bytes32(0)` is the US dollar, and it is the one we use. Another feed can be the benchmark, but it cannot be in the basket. The outcome of an asset is:

```text
up = endAsset * startBenchmark > endBenchmark * startAsset
```

Both benchmark prices are 1 for the dollar. A tie counts as "not higher". The multiplication must not overflow for any positive `int64` prices.

**Commit hash.**

```text
commitHash = keccak256(abi.encode(uint256 roundId, address seller, uint16[] probs, bytes32 salt))
```

The seller's address is inside the hash, so a copied hash cannot be revealed for another seller. The salt must be 32 new random bytes for every entry. The hash contains neither the chain id nor the contract address, so a fresh salt also keeps entries on different deployments unrelated.

Test vector: round `1`, seller `0x1111111111111111111111111111111111111111`, probabilities `[6200, 4500]`, salt `0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f` gives `0x2a3512e2b565fc42c04225799733794346dcedacbb1d45627d774a884df0c275`. Never use this salt in a real entry.

**Score.** Each probability is first clipped to 20–80%. Any `uint16` value is accepted at reveal: values above 8000, including those above 10000, score as 80%. For one asset with clipped probability `p`, outcome `o` (1 or 0) and side `d` (+1 for the right side, −1 for the wrong side, 0 for exactly 50%):

```text
s = 0.9 * (1 - 4 * (p - o)^2) + 0.1 * d
```

The entry's score is the mean over the basket. It is stored as an integer where `1e10` is 100% of the price. Integer math, with probabilities in basis points and `e` as the distance from the outcome (`e = 10000 - p` if the asset ended higher, otherwise `e = p`):

```text
sum over assets of: 90 * (1e8 - 4 * e^2) + 10 * d * 1e8
score = sum / assets.length, truncated toward zero
```

| Stated | Came true | Did not |
| --- | --- | --- |
| 50% | 0 | 0 |
| 55% | +27.1% | −28.9% |
| 60% | +42.4% | −49.6% |
| 70% | +67.6% | −96.4% |
| 80% | +85.6% | −150.4% |

An unrevealed entry scores `-1.6e10`, which is −160%.

## 4. Money

For each copy sold at price `P` with score `S`:

| Case | Seller | Buyer |
| --- | --- | --- |
| `S >= 0` | Receives `P × S` | Gets back `P × (1 − S)` |
| `S < 0` | Loses `P × (−S)` of the collateral | Gets back `P` plus `P × (−S)` |
| Not revealed in time | Loses `1.6 × P` of the collateral | Gets back `P` plus `1.6 × P` |
| Round voided | Gets all the collateral back | Gets back `P` |

Example: the price is 10 USDC and the forecast is 80% on one asset. If it comes true, the seller earns 8.56 and the buyer gets 1.44 back. If not, the buyer gets 25.04: their own 10 plus 15.04 from the collateral.

- **Collateral** is 1.6 × P per copy. The worst revealed score is −150.4%, so it always covers the loss.
- **Copies** are limited to `collateral / (1.6 × P)`, rounded down.
- **Price** is above zero and a multiple of 5 base units, so that 1.6 × P is a whole number.
- **Committing is free.** The seller deposits only the collateral.
- **Rounding:** the seller's share of one copy is `floor(P × S / 1e10)`, rounded down for negative scores too. The buyer gets the rest. Payouts of an entry always add up to its deposits.
- **Amounts:** with `share = sellerShare(P, S)`, which can be negative, a refund pays `P − share` and a payout pays `collateral + sold × share`. In a voided round they pay `P` and `collateral`. `escrowed` grows by every deposit and shrinks by every claim paid out in USDC. Agent balances are part of it too, with their deposits and withdrawals (section 10).
- **One entry** per seller per round, which cannot be changed or cancelled. **One copy** per buyer per entry.
- A seller may buy their own entry. It earns nothing: the money moves between their own wallets.

The contract does not send payouts by itself. A participant claims, or anyone triggers the payout for them; the money can only go to that participant. A refund of a copy bought from an agent balance goes back to that balance (section 10). The cost of settling a round does not depend on the number of buyers.

The contract tracks the total of unpaid deposits and agent balances in `escrowed`. USDC above that total reached the contract outside its functions.

## 5. Roles

| Role | Can do | Cannot do |
| --- | --- | --- |
| Organizer: the deployer, permanent | Create rounds, return intercepted payments (section 9) | Change a round, pause, take deposits, choose a price |
| Relayer: the server wallet, set at deployment | Submit payments signed by participants, buy copies from an agent balance within its daily limit, return a balance to its owner | Change the amount or the payee, redirect payouts, raise a daily limit, send a balance to anyone but its owner |
| Balance owner: any wallet | Deposit, set the daily limit, withdraw | Use another owner's balance |
| Anyone | Settle, reveal, mark unrevealed, void, trigger payouts, submit a daily limit signed by its owner | Receive someone else's money |

There is no proxy, no owner transfer and no address change. A fix is a new deployment: new rounds are created there, and old rounds finish on the old contract.

Until payments are bound to orders (section 9), participants trust the relayer to submit the entry or the purchase they asked for.

## 6. Functions

`Authorization` is `(address from, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)`.

### Constructor

`constructor(address usdc, address priceSource, address relayer)`. The deployer becomes the organizer.

The organizer is `msg.sender` of the constructor and can never be changed, so the organizer wallet must deploy the market directly, with a plain `new YouKnowMarket(...)`. A deployment through a factory makes the factory the organizer, and then nobody can open a round. In a Foundry broadcast, `new YouKnowMarket{salt: ...}(...)` does exactly that: it goes through the CREATE2 factory `0x4e59b44847b379578588920cA78FbF26c0B4956C`. The deployment script checks that `organizer()` is the organizer wallet before it writes any address to `shared/`.

### Write

| Function | Caller | When |
| --- | --- | --- |
| `openRound(uint64 start, uint64 duration, bytes32[] assets, bytes32 benchmark, uint64 revealWindow, uint64 voidDelay)` | Organizer | Any time; `start` is in the future |
| `commitForecast(uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)` | Seller, after USDC `approve` | Before the start |
| `buyForecast(uint256 entryId)` | Buyer, after USDC `approve` | Before the start |
| `commitForecastWithAuthorization(uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral, Authorization auth)` | Relayer; `auth.from` is the seller | Before the start |
| `buyForecastWithAuthorization(uint256 entryId, Authorization auth)` | Relayer; `auth.from` is the buyer | Before the start |
| `settleRound(uint256 roundId, bytes[] startData, bytes[] endData)`, payable | Anyone | From the end of the round, unless it is voided |
| `revealForecast(uint256 entryId, uint16[] probs, bytes32 salt)` | Anyone who knows the forecast | After settlement, before the reveal deadline |
| `markUnrevealed(uint256 entryId)` | Anyone | From the reveal deadline |
| `voidRound(uint256 roundId)` | Anyone | From `end + voidDelay`, if not settled |
| `claimRefund(uint256 entryId)` | Buyer | Once claimable |
| `claimRefundFor(uint256 entryId, address buyer)` | Anyone; pays the buyer | Once claimable |
| `claimPayout(uint256 entryId)` | Seller | Once claimable |
| `claimPayoutFor(uint256 entryId)` | Anyone; pays the seller | Once claimable |
| `returnIntercepted(uint256 value, Authorization auth)` | Organizer; pays the signer | Any time |
| `deposit(uint256 amount)` | Balance owner, after USDC `approve` | Any time |
| `depositWithAuthorization(uint256 amount, Authorization auth)` | Relayer; `auth.from` is the owner | Any time |
| `setDailyLimit(uint256 dailyLimit)` | Balance owner | Any time |
| `setDailyLimitWithSignature(address owner, uint256 dailyLimit, uint256 deadline, bytes signature)` | Anyone who has the owner's signature | Until the deadline, inclusive |
| `buyFromBalance(address owner, uint256 entryId)` | Relayer; `owner` is the buyer | Before the start |
| `withdraw(uint256 amount)` | Balance owner | Any time |
| `withdrawFor(address owner, uint256 amount)` | Relayer; pays the owner | Any time |

"Before the start" is `block.timestamp < start`. "From" includes the exact second.

**Once claimable** means:

- the round is voided; or
- the entry has a score; or
- the round is settled and the reveal deadline has passed. The payout call then records the −160% score itself; or
- for `claimPayout` and `claimPayoutFor` only: the round is settled and the entry sold no copies.

An entry without a score:

- A payout of an unsold entry before the reveal deadline does not score it. The entry stays `Committed` and can still be revealed or marked afterwards.
- A claim at or after the reveal deadline records the −160% score first, also for an entry with no copies sold. The transaction then emits `MarkedUnrevealed` and the claim event.
- An unsold entry that nobody reveals or claims after the deadline gets its score only when someone calls `markUnrevealed`.

`openRound` returns the new `roundId`, and both commit functions return the new `entryId`. The claim functions return nothing; the amount is in the event.

### Read

- `getRound(uint256 roundId)` and `getEntry(uint256 entryId)` return the full structs. An unknown id returns a struct with status 0.
- `entryIdOf(uint256 roundId, address seller)`: 0 if there is no entry.
- `purchaseOf(uint256 entryId, address buyer)` returns `PurchaseStatus`: 0 `None`, 1 `Bought`, 2 `Refunded`.
- `boughtFromBalance(uint256 entryId, address buyer)`: whether this copy was paid from the buyer's agent balance. It stays true after the refund.
- `agentBalanceOf(address owner)` returns `(uint256 balance, uint256 dailyLimit, uint256 spentToday)`. `spentToday` is 0 when nothing was spent in the current UTC day.
- `limitNonceOf(address owner)`: the nonce that the owner's next signed daily limit must carry.
- `claimableRefund(uint256 entryId, address buyer)` and `claimablePayout(uint256 entryId)` return `(bool ready, uint256 amount)`. They return `(false, 0)` when there is nothing to claim: no purchase, already claimed, or not claimable yet. They revert only with `UnknownEntry`. After the reveal deadline they report the −160% amounts even before the score is recorded.
- `revealDeadline(uint256 roundId)` returns `settledAt + revealWindow` as `uint64` for a settled round and 0 otherwise.
- `maxCopies(uint256 entryId)`, `roundCount()`, `entryCount()`.
- `commitHashOf(uint256 roundId, address seller, uint16[] probs, bytes32 salt)`.
- `sellerShare(uint256 price, int256 score)` returns the seller's share of one copy as `int256`. It reverts with `BadPrice` for a price above `uint128` and with `BadScore` for a score outside `int64`.
- `usdc()`, `priceSource()`, `organizer()`, `relayer()`, `escrowed()`.
- `accounted(address authorizer, bytes32 nonce)`: whether a signed payment is already accounted for.
- Constants: `MAX_ASSETS` = 16, `PRICE_STEP` = 5, `COLLATERAL_NUM` = 16, `COLLATERAL_DEN` = 10, `MAX_SPAN` = 30 days, `MIN_WINDOW` = 60 seconds, `SCORE_SCALE` = 1e10, `UNREVEALED_SCORE` = −1.6e10, `MIN_PROBABILITY` = 2000, `MAX_PROBABILITY` = 8000.

### Structs

Field order and types are part of the ABI.

- `Round`: `uint64 start`, `uint64 end`, `uint64 revealWindow`, `uint64 voidDelay`, `uint64 settledAt`, `RoundStatus status`, `uint16 outcomes`, `bytes32 benchmark`, `bytes32[] assets`.
- `Entry`: `address seller`, `uint64 roundId`, `EntryStatus status`, `bool payoutClaimed`, `bytes32 commitHash`, `uint128 price`, `uint128 collateral`, `uint64 sold`, `int64 score`.
- `RoundStatus`: 0 `None`, 1 `Open`, 2 `Settled`, 3 `Voided`.
- `EntryStatus`: 0 `None`, 1 `Committed`, 2 `Revealed`, 3 `Unrevealed`.

Bit `i` of `outcomes` is 1 when asset `i` ended higher. Round and entry ids start at 1. `end` is `start + duration`. Events carry prices, outcomes and scores in 256-bit types although the structs store them in narrower ones; this is intentional.

### Validation

- The lead time to the start and the duration are each above zero and at most 30 days.
- The reveal window and the void delay are each at least `MIN_WINDOW` (60 seconds) and at most 30 days.
- A basket has 1 to 16 assets, with no duplicates, no zero feed and no benchmark.
- The collateral covers at least one copy. Price and collateral fit in `uint128`. Collateral above a whole number of copies is accepted and returned with the payout.
- A stored score is always within `[-1.6e10, 1e10]`.
- A zero commit hash is rejected.
- The contract cannot check the length of a hidden forecast. A forecast of the wrong length can be sold but never revealed, so clients must check it before committing.

## 7. Events

- `RoundOpened(uint256 indexed roundId, uint64 start, uint64 end, bytes32[] assets, bytes32 benchmark, uint64 revealWindow, uint64 voidDelay)`
- `ForecastCommitted(uint256 indexed roundId, uint256 indexed entryId, address indexed seller, bytes32 commitHash, uint256 price, uint256 collateral, uint256 maxCopies)`
- `ForecastBought(uint256 indexed roundId, uint256 indexed entryId, address indexed buyer, uint256 price, uint256 sold)`
- `RoundSettled(uint256 indexed roundId, uint256 outcomes, uint64 settledAt, uint64 revealDeadline, int64[] startPrices, int64[] endPrices)`
- `ForecastRevealed(uint256 indexed roundId, uint256 indexed entryId, address indexed seller, uint16[] probs, bytes32 salt, int256 score)`, with the probabilities as submitted, before clipping, and the salt, so that anyone can recompute the commit hash from the event. The score uses the clipped values, and the app clips to 2000–8000 before it displays probabilities or computes statistics
- `MarkedUnrevealed(uint256 indexed roundId, uint256 indexed entryId, address indexed seller, int256 score)`
- `RefundClaimed(uint256 indexed roundId, uint256 indexed entryId, address indexed buyer, uint256 amount)`
- `PayoutClaimed(uint256 indexed roundId, uint256 indexed entryId, address indexed seller, uint256 amount)`
- `RoundVoided(uint256 indexed roundId)`
- `InterceptedReturned(address indexed authorizer, bytes32 indexed nonce, uint256 amount)`
- `BalanceDeposited(address indexed owner, uint256 amount, uint256 balance)`
- `BalanceWithdrawn(address indexed owner, uint256 amount, uint256 balance)`
- `DailyLimitSet(address indexed owner, uint256 dailyLimit, uint256 nonce)`, with the nonce that this change used
- `BalanceSpent(address indexed owner, uint256 indexed entryId, uint256 amount, uint256 spentToday, uint256 balance)`
- `BalanceRefunded(address indexed owner, uint256 indexed entryId, uint256 amount, uint256 balance)`

Both payment paths emit the same `ForecastCommitted` and `ForecastBought`. A purchase from an agent balance emits `ForecastBought` and `BalanceSpent`, and its refund emits `RefundClaimed` and `BalanceRefunded`. `balance` and `spentToday` in these events are the values after the change. Price arrays follow the order of `assets`; a benchmark other than the dollar comes last. Prices come without their exponent: the app takes it from its own list of feeds.

## 8. Oracle

The market reads prices through the interface `IPriceSource`, so tests can replace Pyth. The Pyth implementation is the contract `PythPriceSource`:

- `updateFee(bytes[] updateData) view returns (uint256)`
- `pricesAt(bytes32[] feedIds, uint64 timestamp, bytes[] updateData) payable returns (Price[])`, where `Price` is `int64 price`, `int32 expo`, `uint64 publishTime`.

The Pyth adapter calls `parsePriceFeedUpdatesUnique`, which accepts only the first price at or after the requested second, and no later than 60 seconds after it. Whoever settles the round therefore cannot choose a convenient price.

- The caller pays the Pyth fee in ETH: `updateFee(startData) + updateFee(endData)`. The market returns the excess. The adapter requires the exact fee, because Pyth keeps any excess.
- The market rejects a wrong number of prices with `BadOracleData`, a price that is not positive or is older than the requested second with `BadOraclePrice(index)`, and a different exponent for the same feed at the start and the end with `ExpoMismatch(index)`.
- If Pyth has no price within those 60 seconds, the round cannot be settled and is voided after the void delay. The deposits stay locked until then.
- The adapter is deployed with `constructor(address pyth, uint64 maxDelay)` and `maxDelay` = 60. Both are permanent and readable through `pyth()` and `maxDelay()`. A price published exactly at `timestamp + maxDelay` is accepted.
- `BadOraclePrice(index)` and `ExpoMismatch(index)` carry the position in the feed list: basket first, benchmark last. For each feed the checks run in this order: positive price, publish time, exponent.

## 9. Signed payments (x402)

An agent signs one USDC `TransferWithAuthorization`, and the relayer submits it and pays the gas. The agent needs neither ETH nor `approve`. This is the message x402 clients sign, which is why the market does not use `ReceiveWithAuthorization`.

- The contract sets the payee (itself) and the amount (the collateral or the price). They are never taken from the request. The only exception is the amount of a deposit (section 10).
- It uses the USDC variant with `bytes signature`, which also accepts smart wallets through EIP-1271.
- All ways to pay share the same rules, copy limit and one-per-participant checks.
- After a successful commit, purchase or deposit, the pair `(from, nonce)` is marked as accounted.
- The signed commit and purchase reject an authorization whose `validBefore` is later than the round start, with `AuthorizationTooLong`. An authorization that outlives a rejected commit or purchase could still be submitted to USDC by anyone.

**Intercepted payments.** Anyone who sees a signed authorization can submit it to USDC directly. The money then arrives with no entry or purchase. `returnIntercepted` returns it to the signer when all of these hold:

- the pair is not accounted yet;
- USDC reports the authorization as used, through `authorizationState(authorizer, nonce)`;
- the signature is valid for this signer, this contract, this amount, these times and this nonce. The digest is the EIP-712 hash of USDC's `TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)` with `to` set to this contract, under USDC's own `DOMAIN_SEPARATOR()`. A signer without code is checked with ECDSA, a signer with code through EIP-1271;
- the balance above `escrowed` covers the amount.

It marks the pair as accounted before the transfer. USDC does not distinguish a used authorization from a cancelled one, and it does not store the amount: the same nonce could have been signed for a different one. So only the organizer can call this function, after finding the transaction and checking that it holds a USDC `Transfer` from the signer to the market for exactly this amount. Otherwise the caller would pay out someone else's surplus. Deposits of entries and purchases and agent balances are never at risk.

**Next version.** The nonce will carry a hash of the action: a commit with its round, forecast hash and price, a purchase with its entry, or a deposit. The contract computes the hash from the call and rejects another nonce, so the relayer cannot replace what a participant signed for.

## 10. Agent balances

A person gives their agent a budget instead of a wallet. The person deposits USDC into the market and sets how much of it can be spent per day. The agent asks the server for a purchase, and the relayer buys the copy from the balance. The contract enforces the limit on every purchase from the balance, whatever the agent or the server does.

Agent balances belong to the second version of the contract and ship only together with nonces that carry a hash of the action (section 9), for commits, purchases and deposits alike. Without that, the limit does not protect a signed deposit: a dishonest relayer could use the signature for a commit in the owner's name instead, with a forecast that nobody can reveal, and an accomplice who buys the copy would get the whole amount.

The agent holds no key and needs no ETH. An agent that has its own wallet does not need a balance: it signs payments itself (section 9).

**What the money can do.** A balance has two exits: a purchase of a copy in the owner's name, and a withdrawal to the owner's address. No function sends it anywhere else.

**Deposit.** `deposit` takes USDC after `approve`. `depositWithAuthorization` takes one signed `TransferWithAuthorization`, so the owner needs no ETH; it follows the rules of section 9 with two differences. The amount comes with the call, and the owner's signature covers it. The contract does not limit `validBefore`, so clients sign deposits that expire within 10 minutes. Otherwise a deposit nobody submitted could be sent to USDC weeks later and would have to be returned by hand. Only the owner's own payment adds to a balance: nobody can deposit for another address.

**Daily limit.**

- It is 0 until the owner sets it, and with 0 nothing can be bought from the balance. Setting it back to 0 pauses the agent. Withdrawals do not depend on it.
- It counts the full price of every copy bought from the balance in the current UTC day, `block.timestamp / 1 days`. A purchase needs `spentToday + price <= dailyLimit`.
- A refund on the same day does not free the limit.
- A new limit works at once and does not reset `spentToday`. If it is below what is already spent, nothing more can be bought until the next UTC day.
- Withdrawals and purchases that the owner pays for from the wallet do not count.
- The limit is in USDC base units and fits in `uint128`.

**Signed limit.** The owner sets the limit with a transaction or with an EIP-712 signature that anyone can submit. Only the owner can authorize a change, up or down.

```text
domain:  name "YouKnowMarket", version "1", chainId, verifyingContract = the market
message: SetDailyLimit(address owner,uint256 dailyLimit,uint256 nonce,uint256 deadline)
```

`nonce` equals `limitNonceOf(owner)`. Every successful call of either function, even with the same value, increases it by one and emits `DailyLimitSet`, so a signature works once, and an older unused signature stops working. An owner without code is checked with ECDSA, an owner with code through EIP-1271. A signature is valid while `block.timestamp <= deadline`. Clients sign short deadlines. `chainId` is the current `block.chainid`. An ECDSA signature is 65 bytes. A signature of another length, one that recovers another address or the zero address, and an EIP-1271 call that fails or returns another value all give `BadSignature`.

Anyone can submit the signature first, and the second transaction then fails with `BadSignature` although the limit is set. The sender therefore checks `limitNonceOf(owner)` after a failure.

Test vector: chain id `84532`, market `0x2222222222222222222222222222222222222222`, owner `0x1111111111111111111111111111111111111111`, daily limit `5000000`, nonce `0`, deadline `1798300800` give the digest `0x235e95f5e3497d49ad8ad6edb779749fbbde5a63dfc1607602fae953bce2e3b7`.

**Purchase.** `buyFromBalance` follows the rules of a normal purchase: before the start, within the copy limit, one copy per buyer per entry. The buyer is the owner, so a person and their agent cannot both buy a copy of the same entry. No USDC moves: the price passes from the balance to the deposits of the round.

**Refund.** `claimRefund` and `claimRefundFor` add the refund of such a copy to the balance, in a scored and in a voided round alike. The agent can spend it again within the limit, and the owner can withdraw it.

**Withdrawal.** The owner calls `withdraw`, or the relayer calls `withdrawFor` when the owner asks for it on the site. Both pay the owner's address only. A copy that is already bought cannot be cancelled; its refund arrives in the balance later and can be withdrawn then.

**Accounting.** `escrowed` includes all balances. A deposit increases it and a withdrawal decreases it. A purchase from a balance and its refund do not change it: the money stays in the contract and changes only its purpose. So `escrowed` grows where USDC is really received, not in the code that all purchases share.

## 11. Errors

Besides the errors below, a call can fail with OpenZeppelin's `ReentrancyGuardReentrantCall()` and `SafeERC20FailedOperation(address token)`, which are not part of the market interface. Checks run in the order listed. `NotOrganizer` and `NotRelayer` come first. `ZeroAddress` applies to each of the three constructor arguments. `NotBuyer` means the address has no purchase of this entry. In `openRound`, a zero feed in the basket gives `BadBasket`, checked before `BenchmarkInBasket`. On the signed commit and purchase the order is `NotRelayer`, then the row for the commit or the purchase, then `AuthorizationTooLong`, then the USDC transfer. In `buyFromBalance` the order is `NotRelayer`, then the row for the purchase, then `DailyLimitExceeded`, then `InsufficientBalance`.

| Where | Errors |
| --- | --- |
| Constructor | `ZeroAddress` |
| `openRound` | `NotOrganizer`, `BadSchedule`, `BadBasket`, `BenchmarkInBasket` |
| Commit, both paths | `UnknownRound`, `RoundStarted`, `AlreadyCommitted`, `ZeroHash`, `BadPrice`, `BadCollateral` |
| Purchase, both paths | `UnknownEntry`, `RoundStarted`, `AlreadyBought`, `SoldOut` |
| Signed commit and purchase | `NotRelayer`, `AuthorizationTooLong`; USDC's own errors pass through |
| `settleRound` | `UnknownRound`, `RoundNotOpen`, `RoundNotEnded`, `InsufficientFee`, `BadOracleData`, `BadOraclePrice(uint256 index)`, `ExpoMismatch(uint256 index)`, `EthRefundFailed` |
| `voidRound` | `UnknownRound`, `RoundNotOpen`, `VoidTooEarly` |
| `revealForecast` | `UnknownEntry`, `RoundNotSettled`, `AlreadyScored`, `RevealWindowClosed`, `WrongForecastLength`, `HashMismatch` |
| `markUnrevealed` | `UnknownEntry`, `RoundNotSettled`, `AlreadyScored`, `RevealWindowOpen` |
| `claimRefund`, `claimRefundFor` | `UnknownEntry`, `NotBuyer`, `RefundAlreadyClaimed`, `NotClaimableYet` |
| `claimPayout`, `claimPayoutFor` | `UnknownEntry`, `NotSeller` (`claimPayout` only), `PayoutAlreadyClaimed`, `NotClaimableYet` |
| `returnIntercepted` | `NotOrganizer`, `AlreadyAccounted`, `AuthorizationNotUsed`, `BadSignature`, `NoSurplus` |
| `deposit` | `ZeroAmount`; USDC's own errors pass through |
| `depositWithAuthorization` | `NotRelayer`, `ZeroAmount`; USDC's own errors pass through |
| `setDailyLimit` | `BadLimit` for a limit above `uint128` |
| `setDailyLimitWithSignature` | `BadLimit`, `SignatureExpired`, `BadSignature`, also for a used or a wrong nonce |
| `buyFromBalance` | `NotRelayer`, the errors of a purchase, `DailyLimitExceeded`, `InsufficientBalance` |
| `withdraw`, `withdrawFor` | `NotRelayer` (`withdrawFor` only), `ZeroAmount`, `InsufficientBalance` |
| `maxCopies`, `claimableRefund`, `claimablePayout` | `UnknownEntry` |
| `sellerShare` | `BadPrice`, `BadScore` |
| Pyth adapter | `ZeroPythAddress`, `WrongFee(uint256 sent, uint256 required)`; errors of the Pyth contract itself, such as no price within the 60 seconds, pass through unchanged |
| Score library | `EmptyForecast` |

## 12. Security requirements

- Every state-changing function is protected against reentrancy and updates state before a transfer. Token transfers are checked: a failed transfer reverts the call. `settleRound` calls the oracle and returns excess ETH, so it is covered too.
- `sum of payouts == sum of deposits` for every entry, whatever the score, the payment path or the order of claims.
- One participant's claim never depends on another participant claiming first.
- `escrowed` always equals the unpaid deposits of all entries and purchases plus the sum of all agent balances.
- In one UTC day, purchases from a balance never exceed the highest limit its owner had authorized for that day. Only the owner's transaction or signature changes the limit.
- The relayer cannot move a balance to any address but its owner's.
- USDC can block an address. A blocked participant must not stop payouts to the others.

**Known limits**

- After `end + voidDelay`, whoever is losing can void a round that nobody settled and avoid the loss. Settlement stays possible after that moment until someone voids. The protection is operational: the void delay is much longer than the time needed to settle.
- The delivery server sees forecasts before the round starts and may fail to deliver one. The contract does not compensate for that.
- Until payments are bound to orders, the relayer is trusted with every signed payment: a dishonest relayer could use an authorization for a different entry, purchase or deposit of the same amount, including a commit in the signer's name.
- The same trust covers purchases from agent balances, up to the daily limit. A signed deposit is exposed in full until nonces carry a hash of the action, which is why balances wait for that (section 10). A deposit through `approve` and `deposit` does not have this problem. A dishonest relayer, or an agent that was tricked, can buy a bad forecast, including one from a seller it colludes with. A copy can cost its buyer at most 85.6% of the price. Neither can withdraw the money to itself or go over the limit; the way to profit from it is a colluding seller, see the next item.
- The organizer chooses the baskets and the durations. An organizer and a relayer acting together can open a round with an almost certain outcome and make that loss almost certain, within every owner's daily limit. The worker holds both keys.
- The relayer can return any balance to its owner at any time, which stops the owner's agent. An owner without ETH also depends on the relayer to withdraw; with ETH the owner calls `withdraw` directly.
- An address with code, including a wallet with an EIP-7702 delegation, is checked only through EIP-1271. If its code does not support that, the owner sets the limit with a transaction.
- The contract does not know which agent asked for a purchase. The server checks that the agent belongs to the owner.
- The day changes at 00:00 UTC. An agent can spend one limit just before midnight and another right after it.
- There is one relayer, forever. If its key is lost or it runs out of ETH, only the direct path works. Anyone who sees the relayer's pending transaction can also submit the authorization to USDC first and make the signed call fail; the money is then returned by hand.
- Returning intercepted money is manual and relies on the organizer's check described in section 9. The organizer is trusted with money above `escrowed`, and with nothing else.
- A seller who misses the reveal window loses the collateral of all sold copies, even if the forecast was right. Buyers have no reason to reveal, so in practice only the seller or the server does.
- The whole collateral is locked until settlement or void, including the part above the sold copies.
- An unsold entry whose payout was claimed before the reveal deadline, or never claimed, gets its −160% score only when someone calls `markUnrevealed`. The operator must call it for every unscored entry after each reveal window, or a bad unsold forecast stays out of the rating.
- Committing is free and the smallest price is 5 base units, so nothing limits mass registration of entries and wallets.
- A history can be faked. An unsold entry costs nothing whatever its score, so many wallets can commit opposite forecasts and keep the lucky one. Buying one's own entries makes such a history look sold. The contract does not prevent this; the rating must not trust unsold or self-bought entries, and a short history proves little.
- A forecast at exactly 50% scores zero on any outcome: the seller earns nothing and the buyer gets the whole price back. Such entries cost nothing and must not improve a seller's history. The rating leaves out forecasts between 45% and 55%.
- The penalty scales with the price. A seller who sets a tiny price has almost nothing at stake, so a buyer should not risk much more on a forecast than its price.
- The organizer chooses the reveal window and the void delay of each round, down to 60 seconds. A window too short to reveal in would make sold entries score −160%. Participants should check a round's parameters before they commit or buy.
- The price source is trusted. One feed without a price blocks the settlement of the whole round.
- If nobody settles, deposits can stay locked for up to 90 days: lead time, duration and void delay of 30 days each.
- The token must have no transfer fee and no rebasing. USDC has neither.
- The code has not been audited.

## 13. Required tests

The contract is ready to deploy when these pass:

1. **Formula:** every row of the score table, and 50% scores zero on either outcome.
2. **Clipping:** 95% scores as 80%, 5% as 20%.
3. **Timing:** commits and purchases at or after the start are rejected.
4. **Limit:** a copy beyond the collateral is not sold.
5. **Length:** a forecast shorter or longer than the basket is not revealed.
6. **Benchmark:** a round with its benchmark in the basket is not created.
7. **Unrevealed:** after the window, the buyer gets the price plus 1.6 of the price.
8. **Deadline:** `markUnrevealed` before settlement and before the reveal deadline is rejected.
9. **Void:** without oracle prices everyone gets their money back.
10. **Balance:** payouts equal deposits, and a second claim is rejected.

Also:

- The commit hash matches the test vector.
- With baskets of 9 and 16 assets, outcomes at index 8 and above land in their own bits.
- Payouts triggered by a third party go to the participant, and are rejected before the entry is claimable.
- A fuzz test: for any score and any order of claims, payouts equal deposits and `escrowed` ends at zero.
- Reentry through the ETH refund in `settleRound` is rejected.
- A signed call after the start reverts, and the money stays with the signer.
- A signed call with `validBefore` later than the round start is rejected.
- A reveal window or a void delay below 60 seconds is rejected.
- `voidRound` one second before `end + voidDelay` is rejected, and `settleRound` still works after that moment until someone voids.
- A reveal at exactly the reveal deadline is rejected.
- A tie in price counts as "not higher".
- A negative score at the price of 5 base units is rounded against the seller and stays within the collateral.
- An unsold entry is paid out before the deadline and can still be marked afterwards.
- A round with a benchmark other than the dollar settles correctly.
- A participant blocked by USDC does not stop the claims of the others.
- A smart wallet (EIP-1271) buys a copy and gets an intercepted payment returned.
- An authorization already used by a commit or a purchase cannot be returned.
- A wrong signature, amount or payee, an expired or not yet valid authorization, and a repeated one are rejected.
- Both payment paths in one round balance to zero after reveal, after the deadline and after a void.
- A returned payment never touches market money. The same authorization cannot be returned twice, even when another intercepted payment of the same amount is on the contract.
- The signed paths also pass on a Base Sepolia fork with the real USDC.

Agent balances:

- With a limit that was never set, or was set to 0, nothing is bought from the balance, and a withdrawal still works.
- Purchases up to exactly the limit pass, and the next one is rejected. The limit renews at 00:00 UTC, not a second earlier.
- A refund on the same day adds to the balance and does not free the limit.
- A withdrawal or a purchase above the balance is rejected with `InsufficientBalance`. A zero deposit, a zero withdrawal and a limit above `uint128` are rejected.
- A limit raised during the day frees only the difference.
- When both the limit and the balance are too small, the error is `DailyLimitExceeded`.
- A limit lowered below what is already spent blocks purchases until the next day.
- An authorization signed for a deposit is rejected by a commit and a purchase, and the other way round.
- The digest of a signed limit matches the test vector.
- A signed limit works once. It is rejected with a wrong signer, owner, amount, contract or chain, after its deadline, and after any later change of the limit. A smart wallet (EIP-1271) sets a limit too.
- Only the relayer can call `depositWithAuthorization`, `buyFromBalance` and `withdrawFor`, and `withdrawFor` pays the owner.
- A copy bought from the wallet cannot be bought again from the balance, and the other way round.
- A refund of a copy bought from a balance goes to the balance in a scored, an unrevealed and a voided round. A refund of a copy bought from the wallet goes to the wallet.
- An authorization already used by a deposit cannot be returned, and an intercepted deposit can. A signed deposit also passes on a Base Sepolia fork with the real USDC.
- One owner's deposits, purchases and withdrawals never change another owner's balance.
- A fuzz test: after any order of deposits, purchases from both sources, claims and withdrawals, `escrowed` equals the unpaid deposits plus all balances, and ends at zero when everyone has claimed and withdrawn.

## 14. Delivery stages

Each stage is a separate pull request.

1. This specification.
2. Foundry project, contract interfaces and the score library. The app can build against the ABI from here.
3. Rounds, commits and purchases with `approve`.
4. Settlement, reveal, payouts (including those triggered by a third party) and void. Tests 1–10 pass.
5. Signed payments and recovery of intercepted payments. They come before the deployment because a deployed contract cannot change, and signed payments are the app's main path. With every function in place, the market is declared as `contract YouKnowMarket is IYouKnowMarket`, so the compiler checks the complete interface, including return types.
6. Pyth adapter and the deployment script, then a trial round on Base Sepolia. The deployment writes the ABI, the addresses of the market, the price source and the relayer, and the deployment block to `shared/`.
7. Agent balances: their interfaces, functions, events, errors and tests. Until this stage the ABI does not have them. A deployment that has them is written to `shared/deployments.json` with `agentBalances: true`. A deployed contract cannot change, so they come with the second version, together with nonces that carry a hash of the action, after the first version is deployed and has completed a full round. Old rounds finish on the old contract.
