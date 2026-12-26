# Court market contract

Status: approved.

`CourtMarket` sells forecasts on yes-or-no questions that no price oracle can answer. The seller backs the forecast with collateral and states the answer when it is known. If the buyer disagrees, a Kleros court decides, and its ruling decides who gets the money.

It is a separate contract for the Kleros track. `YouKnowMarket` ([contract.md](contract.md)) does not use it and does not change: prices are settled by Pyth, everything else can be settled here.

## 1. Scope

| Item | Value |
| --- | --- |
| Network | Gnosis, chain id 100. Mainnet, real money |
| Payment token | USDC.e (Bridged USDC), 6 decimals, `0x2a22f9c3b484c3629090FeED35F17Ff8F88f76F0` |
| Court | Kleros V1 (xKlerosLiquid), `0x9C1dA9A04925bDfDedf0f6421bC7EEa8305F9002` |
| Subcourt and jurors | Court 21, xDai Agentic Court (Fast), 3 jurors |
| Court fee | 0.75 xDAI per juror, 2.25 xDAI per case on 2026-12-26; always read live |
| Highest price | 2 USDC |
| Reveal window | 15 minutes |
| Dispute window | 15 minutes |
| Court timeout | 3 days |

The addresses, subcourt, juror count, highest price and the three durations are constructor arguments and never change after deployment. Payments and collateral are in USDC.e, called USDC below. The court fee is in the native coin, xDAI. The older bridged token with the symbol USDC, `0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83`, is not accepted.

The highest price limits what one deal can lose while the contract is new and not audited. It also keeps a dispute that hopes for a refusal unprofitable: see the known limits in section 9.

The deployment is recorded in `shared/court-deployments.json`, not in `shared/src/deployments.json`: the worker specification treats every entry in that list as a `YouKnowMarket`. The first version needs nothing from the app or the worker.

Not in this version: offers that anyone can buy, several buyers per forecast, appeals, compensation for a forecast that was sold but not delivered, signed payments (x402), a protocol fee.

## 2. Deal lifecycle

1. **Offer.** The seller publishes a question, names the buyer, commits a forecast hash and a price, and deposits collateral in USDC and a court reserve in the native coin.
2. **Purchase.** The named buyer pays the price before sales close. Until then the seller can cancel an unsold offer; after sales close, cancelling is how an unsold offer is refunded.
3. **Delivery.** The seller gives the buyer the forecast off-chain, and the buyer checks it against the hash.
4. **Answer.** From the answer time and within the reveal window, the seller reveals the forecast and states the answer, Yes or No.
5. **Dispute window.** If the buyer agrees or does nothing, the seller's answer becomes final when the window ends.
6. **Dispute.** If the buyer disagrees, they pay the court fee and open a case. The ruling becomes the final answer.
7. **Payout.** Each side claims its money by the table in section 5, USDC and the native coin separately. A forecast is scored only when the seller's answer stands.

If the seller does not answer in time, the forecast gets the worst score and no court is needed.

## 3. Question

The question is a JSON file on IPFS in the Kleros case format (ERC-1497 MetaEvidence). Its `/ipfs/<CID>` link is fixed in the offer, before anyone buys, and the same file goes to the jurors. Nobody can reword the question after a disagreement.

The file must have:

- `question`: one question with the answer Yes or No;
- `description`: the exact rule for Yes, the moment the answer is taken at, with a time zone, the sources to use, and which side has to prove its answer;
- `rulingOptions`: type `single-select`, titles exactly `["Yes", "No"]`, in this order.

Ruling 1 is Yes, 2 is No. Ruling 0, "Refuse to Arbitrate", is added by Kleros and must not be in the file.

The contract cannot read the file. Buyers' clients must check it before the purchase and refuse a file with other options or a missing rule, or an offer whose `answerTime` is earlier than the moment named in the file.

## 4. Forecast and score

The forecast is the probability of Yes in basis points, from 0 to 10000. It is scored as a basket of one asset by the formula in [contract.md](contract.md), section 3, with Yes as "ended higher". The probability is clipped to 20–80% in the same way. A probability above 10000 is rejected at the answer. The contract cannot see it at the offer, so clients must check it before committing: such a forecast can be sold but never revealed.

```text
commitHash = keccak256(abi.encode(uint256 chainId, address market, address seller, uint16 probability, bytes32 salt))
```

The salt must be 32 new random bytes for every offer.

Test vector: chain id `100`, market `0x2222222222222222222222222222222222222222`, seller `0x1111111111111111111111111111111111111111`, probability `6200`, salt `0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f` gives `0x474b378b3918fd1be14f35b7498ad2f7fd9f199903d802a3d00bc5a83ca8ab66`. Never use this salt in a real offer.

## 5. Money

`P` is the price, `S` the score, `F` the fee the buyer paid to the court and `R` the court reserve.

- **Collateral** is exactly 1.6 × P.
- **Price** is above zero, a multiple of 5 base units and at most the highest price, which fits in `uint128`.
- **Court reserve** is the court fee at the moment of the offer. The seller sends exactly that amount.

| Final state | Seller, USDC | Buyer, USDC | Seller, native | Buyer, native |
| --- | --- | --- | --- | --- |
| Cancelled | 1.6 P | – | R | – |
| No answer in time | 0 | 2.6 P | R | 0 |
| Answer not disputed | 1.6 P + share | P − share | R | 0 |
| Court confirms the seller's answer | 1.6 P + share | P − share | R | 0 |
| Court gives the other answer | 0 | 2.6 P | R − min(F, R) | min(F, R) |
| Court refuses, or times out | 1.6 P | P | R | 0 |

`share` is the seller's share of one copy, computed from the seller's answer once it is final. It is negative when the forecast was wrong. Rounding follows [contract.md](contract.md), section 4.

A seller whose answer the court overturns loses the whole collateral, whatever the forecast was. Otherwise a false answer would cost only the court fee.

The side that was wrong about the answer pays for the court. If the court refuses or times out, the buyer bears the fee they paid. The fee itself goes to the court and never returns to the contract.

## 6. Court

- The buyer sends exactly `courtFee()` when opening a dispute. The court would keep any excess and seat extra jurors for it.
- Case id, metaevidence id and evidence group are all the deal id. `MetaEvidence` with the question link is emitted when the case opens, not at the offer.
- The evidence period is short: 30 minutes in court 21. The seller therefore attaches evidence to the answer, the buyer attaches it to the dispute, and the contract publishes both, each under its author's address, in the transaction that opens the case. Either link may be empty. More can be added while the case is open.
- `rule` accepts a call only from the court, once per case, and only stores the ruling. It moves no money, so a failed payout cannot block it.
- There is no appeal. Kleros V1 accepts an appeal only from this contract, and the contract has no function for it.
- A ruling counts only if it arrives before `disputedAt + courtTimeout`. The time of the ruling is stored as `ruledAt` (section 8). A late `rule` call still succeeds. Without a ruling in time, the deal is final as if the court refused, and a later ruling changes nothing, even if nobody has claimed yet.

## 7. Roles

| Role | Can do |
| --- | --- |
| Seller | Offer, cancel an unsold offer, answer |
| Buyer, named in the offer | Buy, open a dispute |
| Court | Give a ruling |
| Anyone | Add evidence to an open case, trigger a payout to its owner |

There is no owner, admin, pause or upgrade.

## 8. Interface

`constructor(address usdc, address court, uint256 subcourtId, uint256 jurors, uint256 maxPrice, uint64 revealWindow, uint64 disputeWindow, uint64 courtTimeout)`. Addresses, the highest price and durations must not be zero, and the juror count must be odd. Deal ids start at 1.

| Function | Caller | When |
| --- | --- | --- |
| `offer(address buyer, string questionURI, bytes32 commitHash, uint256 price, uint64 salesClose, uint64 answerTime) returns (uint256 dealId)`, payable | Seller, after USDC `approve` | Any time; `now < salesClose <= answerTime <= now + 30 days` |
| `cancel(uint256 dealId)`; the seller then claims the deposits | Seller | While unsold |
| `buy(uint256 dealId)` | The buyer named in the offer, after USDC `approve` | Before `salesClose` |
| `answer(uint256 dealId, uint16 probability, bytes32 salt, bool yes, string evidenceURI)` | Seller | From `answerTime`, before `answerTime + revealWindow` |
| `dispute(uint256 dealId, string evidenceURI)`, payable | Buyer | Before `answeredAt + disputeWindow` |
| `rule(uint256 disputeId, uint256 ruling)` | Court | Once per case |
| `submitEvidence(uint256 caseId, string evidenceURI)` | Anyone | While the case is open |
| `claimSellerUsdc(uint256 dealId)`, `claimSellerNative(uint256 dealId)`, `claimBuyerUsdc(uint256 dealId)`, `claimBuyerNative(uint256 dealId)` | Anyone; pays the owner | Once the deal is final |

**Read:**

- `getDeal(uint256 dealId) returns (Deal)`. An unknown id returns a struct with status 0.
- `dealCount() returns (uint256)`.
- `payouts(uint256 dealId) returns (bool ready, uint256 sellerUsdc, uint256 buyerUsdc, uint256 sellerNative, uint256 buyerNative)`. The amounts are zero until the deal is final, and do not change after a claim. An unknown id returns `(false, 0, 0, 0, 0)`.
- `commitHashOf(address seller, uint16 probability, bytes32 salt) returns (bytes32)`.
- `getCase(uint256 caseId) returns (Case)` and `courtFee() returns (uint256)`.
- The constructor values: `usdc`, `court`, `courtExtraData`, `maxPrice`, `revealWindow`, `disputeWindow`, `courtTimeout`.

The buyer is an address other than zero and the seller. It is fixed in the offer and cannot be changed; to sell to somebody else, the seller cancels and makes a new offer.

Each claim pays one coin to one side, once. A claim whose amount is zero reverts with `NothingToClaim`.

A deal is final when it is cancelled; or sold and the reveal window has ended without an answer; or answered and the dispute window has ended without a dispute; or the court has ruled before the timeout; or the timeout has passed without a ruling.

**Deal:** `address seller`, `address buyer`, `DealStatus status`, `bool sellerUsdcClaimed`, `bool sellerNativeClaimed`, `bool buyerUsdcClaimed`, `bool buyerNativeClaimed`, `bool answerYes`, `uint16 probability`, `uint64 salesClose`, `uint64 answerTime`, `uint64 answeredAt`, `uint64 disputedAt`, `uint128 price`, `uint256 courtReserve`, `uint256 courtFeePaid`, `bytes32 commitHash`, `string questionURI`, `string answerEvidenceURI`. `buyer` is set from the offer on, so only the status shows whether the deal is sold.

**DealStatus:** 0 `None`, 1 `Offered`, 2 `Cancelled`, 3 `Sold`, 4 `Answered`, 5 `Disputed`.

**Case**, one per disputed deal: `CaseStatus status`, `uint8 ruling`, `uint64 ruledAt`, `uint256 disputeId`. **CaseStatus:** 0 `None`, 1 `Open`, 2 `Ruled`.

**Events:**

- `Offered(uint256 indexed dealId, address indexed seller, address indexed buyer, string questionURI, bytes32 commitHash, uint256 price, uint256 courtReserve, uint64 salesClose, uint64 answerTime)`
- `Cancelled(uint256 indexed dealId)`
- `Bought(uint256 indexed dealId, address indexed buyer)`
- `Answered(uint256 indexed dealId, uint16 probability, bytes32 salt, bool yes, string evidenceURI)`, with the probability as submitted, so that the commit hash can be checked from the events
- `Disputed(uint256 indexed dealId, uint256 indexed disputeId, uint256 courtFee)`
- `SellerUsdcPaid(uint256 indexed dealId, address indexed seller, uint256 amount)`
- `SellerNativePaid(uint256 indexed dealId, address indexed seller, uint256 amount)`
- `BuyerUsdcPaid(uint256 indexed dealId, address indexed buyer, uint256 amount)`
- `BuyerNativePaid(uint256 indexed dealId, address indexed buyer, uint256 amount)`
- ERC-792 `Ruling` and ERC-1497 `MetaEvidence`, `Dispute` and `Evidence`

**Errors:**

| Where | Errors |
| --- | --- |
| Constructor | `ZeroAddress` (USDC), `ZeroCourt`, `BadJurorCount`, `BadDuration`, `BadPrice` for a highest price that is zero, not a multiple of 5 or above `uint128` |
| `offer` | `BadBuyer` for the zero address or the seller, `EmptyQuestion`, `ZeroHash`, `BadPrice`, `BadSchedule`, `WrongReserve(uint256 sent, uint256 required)` |
| `cancel` | `UnknownDeal`, `NotSeller`, `NotForSale` |
| `buy` | `UnknownDeal`, `NotForSale`, `SalesClosed`, `NotBuyer` |
| `answer` | `UnknownDeal`, `NotSeller`, `NotSold`, `TooEarly`, `WindowClosed`, `BadProbability`, `HashMismatch` |
| `dispute` | `UnknownDeal`, `NotBuyer`, `NotAnswered`, `WindowClosed`, `WrongCourtFee(uint256 sent, uint256 required)` |
| `rule` | `NotCourt`, `UnknownDispute`, `CaseNotOpen`, `BadRuling` |
| `submitEvidence` | `CaseNotOpen`, `EmptyEvidence` |
| The four claims | `UnknownDeal`, `NotFinal`, `AlreadyClaimed`, `NothingToClaim`; `NativeTransferFailed` for the native coin |

Errors of the token, the court and the reentrancy guard pass through unchanged.

## 9. Security requirements

- Every function that moves money is protected against reentrancy and updates state before the transfer.
- For every deal, payouts equal deposits, in USDC and in the native coin.
- One side's claim never depends on the other side's: a blocked USDC address or a contract that rejects native coin stops only its own payout. The same holds for the two coins of one side: a side that cannot receive one of them can still claim the other.
- The final amounts cannot change after the first claim.

**Known limits**

- A buyer who does not receive the forecast can only wait for the result. Delivery is not proved on-chain.
- A buyer who misses the dispute window accepts a false answer.
- A refused or timed-out case refunds both sides, so whoever was losing gains if jurors do not vote. A buyer facing a correct 80% forecast gains 0.856 × P from a refusal and pays the court fee. With a fee of 2.25 xDAI this is unprofitable below a price of 2.63 USDC, and the highest price is set under that.
- A wrong ruling is worth more to the buyer than a refusal: 2.456 × P against a correct 80% forecast. Disputing a true answer pays off when the chance of a wrong ruling exceeds 31% at 2 USDC. At 10 USDC it would be 8%, so the highest price must not be raised without a new review.
- The seller chooses the buyer, but the contract cannot tell whether either of them is also a juror. With 41% of the stake, the share of the largest juror on 2026-12-26, one address gets at least two of three seats in 37% of cases.
- A seller who misses the reveal window loses the whole collateral even with a correct forecast.
- The penalty for a false answer is limited by the collateral. A seller with a wrong 80% forecast would keep only 0.096 × P of the 1.6 × P collateral by answering honestly, so they risk little by lying.
- If the court fee rises between the offer and the dispute, a buyer who wins gets back only the reserve and bears the difference.
- Without appeals, one wrong ruling is final and can cost an honest seller the whole collateral.
- The court fee does not depend on the price. For a deal of a few USDC it can cost more than the amount in dispute, so a buyer may accept a false answer.
- The court is new. Before our first deal it had decided one case, and one juror cast all three votes in it. Few jurors have a stake there, so one of them can decide a case alone.
- The court contract is upgradeable by its governor. An upgrade could change its fee or rules.
- If the court cannot open a case during the dispute window, the buyer cannot dispute and the seller's answer stands.
- A ruling counts only after someone executes it in the court. If nobody does before the timeout, the deal is refunded.
- USDC.e is a bridged token and can be paused, or block an address, by its issuer.

## 10. Required tests

1. Every row of the table in section 5, with the balances of both sides and of the contract.
2. Payouts equal deposits for any price, probability, answer and ruling (fuzz).
3. Every time limit, one second before and exactly at the limit.
4. Wrong caller, wrong reserve, wrong court fee, wrong price step, and a reveal that does not match the hash are rejected.
5. A court fee that rises or falls between the offer and the dispute.
6. A ruling after the timeout, before and after a claim, does not change the payouts.
7. A second claim of the same coin is rejected. A blocked side does not stop the other one, and a coin that a side cannot receive does not stop its other coin.
8. A case is opened in the real court on a fork of Gnosis, and a deal is paid out there in the real USDC.e.
9. A price above the highest price is rejected, and so is every invalid constructor argument.
10. An offer whose answer time is more than 30 days away is rejected.
11. An unsold offer is cancelled after sales close. Only the named buyer can buy, and an offer that names the zero address or the seller is rejected.
12. A native coin receiver that calls back into the contract gains nothing.
13. Each side's evidence is published under its own address.
14. The commit hash matches the test vector.

## 11. Demo and court operation

A short question with an answer that anyone can check. The first deal asked about an Ethereum block, the second about an hourly round of ETH, the kind of forecast `YouKnowMarket` sells. The seller answers it falsely on purpose, the buyer opens a case with evidence, the court rules, and the buyer gets the price, the compensation and the court fee back. The question file says that the deal is a test and that both sides are ours, so the jurors know it when they decide. This makes a refusal more likely, and the demo is planned for that ruling too.

Both parties are ours: a script prepares each step and a person signs it. The jurors are not ours. We do not stake in court 21 or ask jurors for a vote.

- **Cost of one case:** 2.25 xDAI to the court, plus gas and $0.01 USDC on Base for each file uploaded to IPFS. The seller's reserve is another 2.25 xDAI, and the collateral is 1.6 of the price.
- **Time to a ruling:** up to 30 minutes for evidence, 50 to commit votes, 10 to reveal them and 60 for the appeal period, which runs even without appeals. Drawing jurors adds more. The first case in this court took about 3 hours.
- **Court steps** (phases, drawing, periods, execution of the ruling) are normally triggered by a Kleros service. Anyone may call them, and we must be ready to.
- **Schedule:** a slow case can take over 4 hours, so the demo dispute is opened early enough to leave time for a second one.
- **Who runs it:** the project owner holds both wallets and signs every transaction. A script prepares each step: checking and uploading the question and the evidence, the offer, the purchase, the answer, the dispute, the court steps and the claims. The answer and dispute windows are 15 minutes each, so both sides are attended for the whole run.
- **Wallets:** new ones for the seller and the buyer, holding only the demo amounts. Their keys are never used on Base Sepolia, by the worker or for other deployments.
- **Buyer's agent:** `deal.sh gnosis agent` checks the seller's answer with an AI model that sees the question and its sources but not that answer. It writes the evidence only when the two answers differ and every quoted value is in the source. If the answer is unclear, or a source does not open or is not supported, it leaves the decision to a person. The agent has no keys: a person confirms the upload and the dispute. Cases 1159 and 1162 were opened before the agent existed.
- **Question:** the answer must be easy to check from public sources, and all evidence is attached when the case opens. Jurors may refuse a case that looks staged or unclear.
- **Open offers:** our seller keeps only a few offers open at once, because each one exposes its collateral and court reserve.

What the demo shows for each ruling:

| Ruling | Shown |
| --- | --- |
| The other answer | The seller loses the collateral, the buyer gets everything back with compensation |
| The seller's answer | The court confirmed a false answer: shown as it happened, with the payout by the table |
| Refused | Both sides are refunded. We say that the jurors did not decide, and open a second case if there is time |
