# Kleros case 1159: a false answer on purpose

The first deal of `CourtMarket` on Gnosis mainnet, with real money, on 2026-12-26. It shows that a seller who lies about the outcome is judged by a court that we do not control. The rules are in [`docs/specs/court-market.md`](../../specs/court-market.md).

**Status:** the case is open, there is no ruling yet.

**This is a test.** Both the seller and the buyer are ours, and the seller gave a false answer on purpose. The question file tells the jurors that it is a test and that both sides are one team. It does not say that the false answer was deliberate. The jurors are not ours: we have no stake in this court and do not vote.

## Links

| What | Where |
| --- | --- |
| Case in the Kleros court | [court.kleros.io/100/cases/1159](https://court.kleros.io/100/cases/1159) |
| Stages and votes | [klerosboard.com/100/cases/1159](https://klerosboard.com/100/cases/1159) |
| Contract | [`0xdf33FA977F38403CB5C1533Aca5D3F402d2f903b`](https://gnosisscan.io/address/0xdf33FA977F38403CB5C1533Aca5D3F402d2f903b), deal 1 |
| Verified source | [Sourcify](https://repo.sourcify.dev/100/0xdf33FA977F38403CB5C1533Aca5D3F402d2f903b), exact match |
| Question for the jurors | [IPFS](https://cdn.kleros.link/ipfs/QmNeL1v6bhjHxxnYiGEbhXPQStpiwAW6XWdek27ARuvSUz), copy in [question.json](question.json) |
| Buyer's evidence | [IPFS](https://cdn.kleros.link/ipfs/QmehxR2da89TDFn93JZsjH6qmKkWq98r1HBCtMfPmTkgyx), copy in [evidence.json](evidence.json) |

## The dispute

- **Question:** was Ethereum block 26713217 produced at or before 08:05:00 UTC?
- **Forecast:** 80% for Yes, sold for 1 USDC with 1.6 USDC of collateral.
- **What happened:** the block came at 08:05:11 UTC, 11 seconds late. The correct answer is **No**. Check it on [Etherscan](https://etherscan.io/block/26713217).
- **What the seller stated:** **Yes**, without evidence.
- **What the buyer did:** paid 2.25 xDAI to the court and attached the block header.

## Transactions

Times are in UTC. The seller is `0xB780e2A339291B8AA2Cbeb52252facE2793905a7`, the buyer is `0xFC041e11cfBaC74b6b8C7D54e4BFCB633498ef78`.

| Time | Step | Who | What moved | Transaction |
| --- | --- | --- | --- | --- |
| 07:55:45 | Deploy | Seller | Nothing | [`0xb71fefa9…`](https://gnosisscan.io/tx/0xb71fefa90f68210015b4b7cf6e614a208b5253ccb38adbab018b8fb7214f35c7) |
| 07:57:45 | Offer | Seller | 1.6 USDC and 2.25 xDAI to the contract | [`0xa820dd46…`](https://gnosisscan.io/tx/0xa820dd467bf325aaa9a86c095a8fe532da17a1f2fcb0a25c3f2e240a81beb4af) |
| 07:58:55 | Purchase | Buyer | 1 USDC to the contract | [`0x161e66bc…`](https://gnosisscan.io/tx/0x161e66bc7b94c6f86280894a3654a9394aecf0c4029111caa2b33875428da318) |
| 08:08:40 | False answer | Seller | Nothing | [`0x2725183f…`](https://gnosisscan.io/tx/0x2725183f8ea48c75bae0f981922a617ea1f423e0a956ba915de8f6c086277b4f) |
| 08:10:10 | Dispute | Buyer | 2.25 xDAI to the court | [`0x8cf3d0c4…`](https://gnosisscan.io/tx/0x8cf3d0c46b7aa486e0ce051ad11cd164f9640fa069db666d926b3cce2f380a65) |

The offer and the purchase each had an `approve` transaction for USDC before them. Foundry's records of all seven transactions are in [`contracts/broadcast/CourtDeal.s.sol/100/`](../../../contracts/broadcast/CourtDeal.s.sol/100/). USDC here is USDC.e, `0x2a22f9c3b484c3629090FeED35F17Ff8F88f76F0`. The two uploads to IPFS cost 0.01 USDC each on Base.

## Money

The contract holds 2.6 USDC and 2.25 xDAI until the deal is final and the payouts are claimed. It pays by section 5 of the specification:

| Ruling | Seller | Buyer |
| --- | --- | --- |
| No, the seller lied | Nothing | 2.6 USDC and 2.25 xDAI |
| Yes, as the seller said | 2.456 USDC and 2.25 xDAI | 0.144 USDC |
| Refused, or none by 2026-12-29 08:10:10 UTC | 1.6 USDC and 2.25 xDAI | 1 USDC |

## Result

To be added after the ruling: the votes, the ruling, the payout transactions and the final balances.

## Tests before mainnet

- **Unit and fuzz tests:** 40 for the court contracts, in `contracts/test/court/`. Together with the fork tests below they cover section 10 of the specification.
- **Fork of Gnosis:** 3 tests with the real court contract, two of them full deals in the real USDC.e. The ruling is given in the court's name. A full case was also run by hand up to `executeRuling` and the payout, with the drawn jurors impersonated.
- **Rehearsal on Chiado:** the same steps with a test token and a practice court whose ruling we chose. The buyer got 2.6 test USDC and the court fee, and the contract ended empty. Market: [`0x4D3b6fa5ace47c3560861211D651727aB2A2B8FC`](https://gnosis-chiado.blockscout.com/address/0x4D3b6fa5ace47c3560861211D651727aB2A2B8FC).
