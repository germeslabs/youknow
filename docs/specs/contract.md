# Forecast market contract

Status: approved.

The contract, `YouKnowMarket`, runs forecast rounds, holds buyers' payments and sellers' collateral in USDC, scores revealed forecasts against oracle prices and pays both sides.

## 1. Scope

| Item | Value |
| --- | --- |
| Network | Base Sepolia, chain id 84532. Testnet only |
| Payment token | USDC, 6 decimals, `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| Oracle | Pyth, `0xA2aa501b19aff244D90cc15a4Cf739D2725B5729` |
| ETH/USD feed | `0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace` |
| SOL/USD feed | `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` |
| BTC/USD feed | `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43` |
| HYPE/USD feed | `0x4279e31cc369bbcc2faf022b382b080e32a8e689ff20fbc530d2a603eb6cd98b` |
| BNB/USD feed | `0x2f95862b045670cd22bee3114c39763a4a08beeb663b145d283c31d7d1101c4f` |

Not in this version: protocol fee, compensation for a forecast that was sold but not delivered, a minimum history for the rating, an on-chain registry of contract versions.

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
- **Amounts:** with `share = sellerShare(P, S)`, which can be negative, a refund pays `P − share` and a payout pays `collateral + sold × share`. In a voided round they pay `P` and `collateral`. `escrowed` grows by every deposit and shrinks by every claim.
- **One entry** per seller per round, which cannot be changed or cancelled. **One copy** per buyer per entry.
- A seller may buy their own entry. It earns nothing: the money moves between their own wallets.

The contract does not send payouts by itself. A participant claims, or anyone triggers the payout for them; the money can only go to that participant. The cost of settling a round does not depend on the number of buyers.

The contract tracks the total of unpaid deposits in `escrowed`. USDC above that total reached the contract outside its functions.

## 5. Roles

| Role | Can do | Cannot do |
| --- | --- | --- |
| Organizer: the deployer, permanent | Create rounds, return intercepted payments (section 9) | Change a round, pause, take deposits, choose a price |
| Relayer: the server wallet, set at deployment | Submit payments signed by participants | Change the amount or the payee, redirect payouts |
| Anyone | Settle, reveal, mark unrevealed, void, trigger payouts | Receive someone else's money |

There is no proxy, no owner transfer and no address change. A fix is a new deployment: new rounds are created there, and old rounds finish on the old contract.

A seller's signed payment is bound to the commit it was signed for (section 9), so the relayer is trusted only to submit it. A buyer's signed payment is not bound to its entry yet, and buyers trust the relayer to buy the entry they asked for.

## 6. Functions

`Authorization` is `(address from, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)`.

### Constructor

`constructor(address usdc, address priceSource, address relayer)`. The deployer becomes the organizer.

The organizer is `msg.sender` of the constructor and can never be changed, so the organizer wallet must deploy the market directly, with a plain `new YouKnowMarket(...)`. A deployment through a factory makes the factory the organizer, and then nobody can open a round. In a Foundry broadcast, `new YouKnowMarket{salt: ...}(...)` does exactly that: it goes through the CREATE2 factory `0x4e59b44847b379578588920cA78FbF26c0B4956C`. The deployment script takes the organizer's address separately from the key and sends nothing if they do not match. `organizer()` is read back from the network before any address is written to `shared/`.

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
- `claimableRefund(uint256 entryId, address buyer)` and `claimablePayout(uint256 entryId)` return `(bool ready, uint256 amount)`. They return `(false, 0)` when there is nothing to claim: no purchase, already claimed, or not claimable yet. They revert only with `UnknownEntry`. After the reveal deadline they report the −160% amounts even before the score is recorded.
- `revealDeadline(uint256 roundId)` returns `settledAt + revealWindow` as `uint64` for a settled round and 0 otherwise.
- `maxCopies(uint256 entryId)`, `roundCount()`, `entryCount()`.
- `commitHashOf(uint256 roundId, address seller, uint16[] probs, bytes32 salt)`.
- `commitNonceOf(uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)`: the nonce a signed commit must carry (section 9).
- `COMMIT_NONCE_TAG`: the first 8 bytes of every commit nonce, `bytes8(keccak256("YouKnowMarket.commit"))` = `0xcd71e99d1542f232`.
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

Both payment paths emit the same `ForecastCommitted` and `ForecastBought`. Price arrays follow the order of `assets`; a benchmark other than the dollar comes last. Prices come without their exponent: the app takes it from its own list of feeds.

## 8. Oracle

The market reads prices through the interface `IPriceSource`, so tests can replace Pyth. The Pyth implementation is the contract `PythPriceSource`:

- `updateFee(bytes[] updateData) view returns (uint256)`
- `pricesAt(bytes32[] feedIds, uint64 timestamp, bytes[] updateData) payable returns (Price[])`, where `Price` is `int64 price`, `int32 expo`, `uint64 publishTime`.

The Pyth adapter calls `parsePriceFeedUpdatesUnique`, which accepts only the first price at or after the requested second, and no later than 60 seconds after it. Whoever settles the round therefore cannot choose a convenient price.

- The caller pays the Pyth fee in ETH: `updateFee(startData) + updateFee(endData)`. The market returns the excess. The adapter requires the exact fee, because Pyth keeps any excess.
- The market rejects a wrong number of prices with `BadOracleData`, a price that is not positive or is older than the requested second, or a start price published at or after the round's end, with `BadOraclePrice(index)`, and a different exponent for the same feed at the start and the end with `ExpoMismatch(index)`.
- If Pyth has no price within those 60 seconds, the round cannot be settled and is voided after the void delay. The deposits stay locked until then.
- The adapter is deployed with `constructor(address pyth, uint64 maxDelay)` and `maxDelay` = 60. Both are permanent and readable through `pyth()` and `maxDelay()`. A price published exactly at `timestamp + maxDelay` is accepted.
- `BadOraclePrice(index)` and `ExpoMismatch(index)` carry the position in the feed list: basket first, benchmark last. For each feed the checks run in this order: positive price, publish time, exponent. A start price published at or after the end means that the feed was silent for the whole round: the same price would count for both moments, so the round cannot be settled with it and is left to be voided.

## 9. Signed payments (x402)

An agent signs one USDC `TransferWithAuthorization`, and the relayer submits it and pays the gas. The agent needs neither ETH nor `approve`. This is the message x402 clients sign, which is why the market does not use `ReceiveWithAuthorization`.

- The contract sets the payee (itself) and the amount (the collateral or the price). They are never taken from the request.
- It uses the USDC variant with `bytes signature`, which also accepts smart wallets through EIP-1271.
- Both payment paths share the same rules, copy limit and one-per-participant checks.
- After a successful commit or purchase, the pair `(from, nonce)` is marked as accounted.
- A signed commit is bound to its order. The nonce of the authorization must be the one `commitNonceOf` returns: `COMMIT_NONCE_TAG` followed by the first 24 bytes of `keccak256(abi.encode(block.chainid, market, roundId, commitHash, price, collateral))`, with all six values encoded as 32-byte words. Any other nonce is rejected with `NonceNotForThisCommit`. The market therefore takes the seller's payment for this commit only. Test vector: chain `84532`, market `0x2222222222222222222222222222222222222222`, round `1`, the commit hash of the test vector in section 3, price `10000000` and collateral `16000000` give `0xcd71e99d1542f2320f79aa2b9d9c26e039c9754d530d85a7fdb6cdea5c3d6ccf`.
- A signed purchase keeps a nonce of the client's choice, so that standard x402 clients can pay without knowing the market. The one exception: a nonce that starts with `COMMIT_NONCE_TAG` is rejected with `NonceReservedForCommits`, so a payment signed for a commit does not pay for a purchase. A random nonce starts with the tag once in 2^64 times; the client then signs again.
- For a commit, the client computes the commit hash and the nonce itself, or checks them before signing. For a purchase, it chooses a random nonce itself, or refuses to sign one that starts with `COMMIT_NONCE_TAG`: such a payment is for a commit, whatever the server calls it. In both cases it also checks that the payee is the market and the amount is the expected one. A nonce taken unchecked from a server protects nothing.
- A seller whose authorization expired unused can sign the same order again. One whose authorization was used outside the market commits again with a new salt, which gives a new hash and a new nonce.
- The signed paths reject an authorization whose `validBefore` is later than the round start, with `AuthorizationTooLong`. An authorization that outlives a rejected commit or purchase could still be submitted to USDC by anyone.

**Intercepted payments.** Anyone who sees a signed authorization can submit it to USDC directly. The money then arrives with no entry or purchase. `returnIntercepted` returns it to the signer when all of these hold:

- the pair is not accounted yet;
- USDC reports the authorization as used, through `authorizationState(authorizer, nonce)`;
- the signature is valid for this signer, this contract, this amount, these times and this nonce. The digest is the EIP-712 hash of USDC's `TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)` with `to` set to this contract, under USDC's own `DOMAIN_SEPARATOR()`. A signer without code is checked with ECDSA, a signer with code through EIP-1271;
- the balance above `escrowed` covers the amount.

It marks the pair as accounted before the transfer. USDC does not distinguish a used authorization from a cancelled one, and it does not store the amount: the same nonce could have been signed for a different one. So only the organizer can call this function, after finding the transaction and checking that it holds the USDC `AuthorizationUsed` event of this signer and nonce, followed directly by a `Transfer` from the signer to the market for exactly this amount. One such transfer justifies one return. Otherwise the caller would pay out someone else's surplus. Deposits of entries and purchases are never at risk.

**Next version.** The nonce of a purchase will carry a hash of the order too, so that the relayer cannot replace the entry a buyer signed for.

## 10. Errors

Besides the errors below, a call can fail with OpenZeppelin's `ReentrancyGuardReentrantCall()` and `SafeERC20FailedOperation(address token)`, which are not part of the market interface. Checks run in the order listed. `NotOrganizer` and `NotRelayer` come first. `ZeroAddress` applies to each of the three constructor arguments. `NotBuyer` means the address has no purchase of this entry. In `openRound`, a zero feed in the basket gives `BadBasket`, checked before `BenchmarkInBasket`. On the signed paths the order is `NotRelayer`, then the row for the commit or the purchase, then `NonceNotForThisCommit` for a commit or `NonceReservedForCommits` for a purchase, then `AuthorizationTooLong`, then the USDC transfer.

| Where | Errors |
| --- | --- |
| Constructor | `ZeroAddress` |
| `openRound` | `NotOrganizer`, `BadSchedule`, `BadBasket`, `BenchmarkInBasket` |
| Commit, both paths | `UnknownRound`, `RoundStarted`, `AlreadyCommitted`, `ZeroHash`, `BadPrice`, `BadCollateral` |
| Purchase, both paths | `UnknownEntry`, `RoundStarted`, `AlreadyBought`, `SoldOut` |
| Signed paths | `NotRelayer`, `NonceNotForThisCommit` (commit only), `NonceReservedForCommits` (purchase only), `AuthorizationTooLong`; USDC's own errors pass through |
| `settleRound` | `UnknownRound`, `RoundNotOpen`, `RoundNotEnded`, `InsufficientFee`, `BadOracleData`, `BadOraclePrice(uint256 index)`, `ExpoMismatch(uint256 index)`, `EthRefundFailed` |
| `voidRound` | `UnknownRound`, `RoundNotOpen`, `VoidTooEarly` |
| `revealForecast` | `UnknownEntry`, `RoundNotSettled`, `AlreadyScored`, `RevealWindowClosed`, `WrongForecastLength`, `HashMismatch` |
| `markUnrevealed` | `UnknownEntry`, `RoundNotSettled`, `AlreadyScored`, `RevealWindowOpen` |
| `claimRefund`, `claimRefundFor` | `UnknownEntry`, `NotBuyer`, `RefundAlreadyClaimed`, `NotClaimableYet` |
| `claimPayout`, `claimPayoutFor` | `UnknownEntry`, `NotSeller` (`claimPayout` only), `PayoutAlreadyClaimed`, `NotClaimableYet` |
| `returnIntercepted` | `NotOrganizer`, `AlreadyAccounted`, `AuthorizationNotUsed`, `BadSignature`, `NoSurplus` |
| `maxCopies`, `claimableRefund`, `claimablePayout` | `UnknownEntry` |
| `sellerShare` | `BadPrice`, `BadScore` |
| Pyth adapter | `ZeroPythAddress`, `WrongFee(uint256 sent, uint256 required)`; errors of the Pyth contract itself, such as no price within the 60 seconds, pass through unchanged |
| Score library | `EmptyForecast` |

## 11. Security requirements

- Every state-changing function is protected against reentrancy and updates state before a transfer of tokens or a return of ETH. The one exception is the oracle fee: `settleRound` pays the price source before it marks the round as settled, because it needs the prices first; a price source that looks at the round during that call still sees it open. Token transfers are checked: a failed transfer reverts the call. `settleRound` calls the oracle and returns excess ETH, so it is covered too.
- `sum of payouts == sum of deposits` for every entry, whatever the score, the payment path or the order of claims.
- One participant's claim never depends on another participant claiming first.
- USDC can block an address. A blocked participant must not stop payouts to the others.

**Known limits**

- After `end + voidDelay`, whoever is losing can void a round that nobody settled and avoid the loss. Settlement stays possible after that moment until someone voids. The protection is operational: the void delay is much longer than the time needed to settle.
- The delivery server sees forecasts before the round starts and may fail to deliver one. The contract does not compensate for that.
- A signed purchase does not name its entry yet, so buyers trust the relayer to buy the entry they asked for. Through the market's functions a commit authorization cannot pay for a purchase or for a different commit, and a purchase authorization cannot pay for a commit. The contract knows the two apart only by the nonce, so this holds only for a client that follows the rule of section 9: it chooses or checks the nonce before it signs. Whoever holds an authorization can still submit it to USDC directly; the organizer can then return that money, within the limits below.
- There is one relayer, forever. If its key is lost or it runs out of ETH, only the direct path works. Anyone who sees the relayer's pending transaction can also submit the authorization to USDC first and make the signed call fail; the money is then returned by hand.
- Returning intercepted money is manual and relies on the organizer's check described in section 9. The organizer is trusted with money above `escrowed`, and with nothing else.
- An intercepted payment is returned only while the signer's signature is still valid at the moment of the return. A smart wallet that changed its owner, a wallet that got code which rejects the old signature, or a wallet whose answer depends on who asks, cannot get the money back, so the organizer should return intercepted payments promptly.
- Wallets whose signatures expire are not supported for signed payments. A smart wallet with a session key that ends at `validBefore` is the plain case: after that moment the wallet rejects its own signature, `returnIntercepted` fails with `BadSignature`, and an intercepted payment stays on the contract above `escrowed` for good. Only that signer's intercepted payment is affected, and whoever intercepted it gains nothing. Plain keys and smart wallets with a permanent owner key are not affected. The app must say so before it accepts a signed payment, and the worker should look for an interception as soon as a payment fails, not only after `validBefore`, so that a return is still possible while the session lasts.
- A seller who misses the reveal window loses the collateral of all sold copies, even if the forecast was right. Buyers have no reason to reveal, so in practice only the seller or the server does.
- The whole collateral is locked until settlement or void, including the part above the sold copies.
- An unsold entry whose payout was claimed before the reveal deadline, or never claimed, gets its −160% score only when someone calls `markUnrevealed`. The operator must call it for every unscored entry after each reveal window, or a bad unsold forecast has no score in the contract.
- Committing is free and the smallest price is 5 base units, so nothing limits mass registration of entries and wallets.
- A history can be faked. An unsold entry costs nothing whatever its score, so many wallets can commit opposite forecasts and keep the lucky one. Buying one's own entries makes such a history look sold. The contract does not prevent this; whoever shows a history must say so, and a short one proves little.
- A forecast at exactly 50% scores zero on any outcome: the seller earns nothing and the buyer gets the whole price back. Such entries cost nothing and must not improve a seller's history. How the site counts such forecasts, and those between 45% and 55%, is in [backend.md, section 7](backend.md#7-seller-numbers).
- The penalty scales with the price. A seller who sets a tiny price has almost nothing at stake, so a buyer should not risk much more on a forecast than its price.
- The organizer chooses the reveal window and the void delay of each round, down to 60 seconds. A window too short to reveal in would make sold entries score −160%. Participants should check a round's parameters before they commit or buy.
- The price source is trusted. One feed without a price blocks the settlement of the whole round.
- If nobody settles, deposits stay locked until someone voids the round, which is possible up to 90 days after it was opened: lead time, duration and void delay of 30 days each. A round settled just before it could be voided adds the reveal window, so an unrevealed entry can stay locked for almost 120 days. Neither a void nor a settlement happens by itself: while nobody calls, the deposits stay locked.
- The token must have no transfer fee and no rebasing. USDC has neither.
- The code has not been audited.

## 12. Required tests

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
- A signed commit whose nonce does not name this chain, market, round, forecast, price and collateral is rejected, and so is one with a free nonce. A commit nonce does not pay for a purchase. The commit nonce matches the test vector.
- A start price published at or after the round's end is rejected, also for the benchmark.
- Both payment paths in one round balance to zero after reveal, after the deadline and after a void.
- A returned payment never touches market money. The same authorization cannot be returned twice, even when another intercepted payment of the same amount is on the contract.
- The Pyth adapter accepts a price published exactly 60 seconds after the requested one and rejects one published a second later. It rejects a price that is not the first, a missing feed, and any fee but the exact one.
- The signed paths also pass on a Base Sepolia fork with the real USDC, and a whole round passes there with the real Pyth contract and real signed prices.
- The deployment script refuses another chain, a key that is not the organizer's, and one wallet for both roles.

## 13. Delivery stages

Each stage is a separate pull request.

1. This specification.
2. Foundry project, contract interfaces and the score library. The app can build against the ABI from here.
3. Rounds, commits and purchases with `approve`.
4. Settlement, reveal, payouts (including those triggered by a third party) and void. Tests 1–10 pass.
5. Signed payments and recovery of intercepted payments. They come before the deployment because a deployed contract cannot change, and signed payments are the app's main path. With every function in place, the market is declared as `contract YouKnowMarket is IYouKnowMarket`, so the compiler checks the complete interface, including return types.
6. Pyth adapter and the deployment script, then a trial round on Base Sepolia. After the deployment, the addresses of the market, USDC and the price source, the ABI version and the deployment block are recorded in `shared/src/deployments.json`. The organizer and the relayer are read from the contract.
