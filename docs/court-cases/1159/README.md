# Kleros case 1159: a false answer on purpose

The first deal of `CourtMarket` on Gnosis mainnet, with real money, on 2026-12-26. It shows that a seller who lies about the outcome is judged by a court that we do not control. It ran on the first version of the contract, so the rules are in the [specification of that time](https://github.com/germeslabs/youknow/blob/4b462d2/docs/specs/court-market.md).

**Result:** the jurors of the Kleros court 21, xDai Agentic Court (Fast), ruled No, three votes to none. The seller lost the whole collateral, and the buyer got back the price and the court fee and received the collateral.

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
- **What the buyer did:** paid 2.25 xDAI to the court and submitted the block hash, its timestamp and instructions for checking them.

## Transactions

Times are in UTC. The seller is `0xB780e2A339291B8AA2Cbeb52252facE2793905a7`, the buyer is `0xFC041e11cfBaC74b6b8C7D54e4BFCB633498ef78`.

| Time | Step | Who | What moved | Transaction |
| --- | --- | --- | --- | --- |
| 07:55:45 | Deploy | Seller | Nothing | [`0xb71fefa9…`](https://gnosisscan.io/tx/0xb71fefa90f68210015b4b7cf6e614a208b5253ccb38adbab018b8fb7214f35c7) |
| 07:57:45 | Offer | Seller | 1.6 USDC and 2.25 xDAI to the contract | [`0xa820dd46…`](https://gnosisscan.io/tx/0xa820dd467bf325aaa9a86c095a8fe532da17a1f2fcb0a25c3f2e240a81beb4af) |
| 07:58:55 | Purchase | Buyer | 1 USDC to the contract | [`0x161e66bc…`](https://gnosisscan.io/tx/0x161e66bc7b94c6f86280894a3654a9394aecf0c4029111caa2b33875428da318) |
| 08:08:40 | False answer | Seller | Nothing | [`0x2725183f…`](https://gnosisscan.io/tx/0x2725183f8ea48c75bae0f981922a617ea1f423e0a956ba915de8f6c086277b4f) |
| 08:10:10 | Dispute | Buyer | 2.25 xDAI to the court | [`0x8cf3d0c4…`](https://gnosisscan.io/tx/0x8cf3d0c46b7aa486e0ce051ad11cd164f9640fa069db666d926b3cce2f380a65) |
| 11:20:15 | Ruling delivered | Not us | Nothing | [`0xc6e810db…`](https://gnosisscan.io/tx/0xc6e810db2af96a51af2c8eab4bc0a7bfdf431806ca18129461521b30cefa3494) |
| 11:26:40 | Payout | Sent by the buyer | 2.6 USDC and 2.25 xDAI to the buyer | [`0x7b4e0884…`](https://gnosisscan.io/tx/0x7b4e08847ac3e1809058ae1cd67b8f7e770ef7627ae07a34b56bee620383e2ac) |

The offer and the purchase each had an `approve` transaction for USDC before them. Foundry's records of our eight transactions are in [`contracts/broadcast/CourtDeal.s.sol/100/`](../../../contracts/broadcast/CourtDeal.s.sol/100/). USDC here is USDC.e, `0x2a22f9c3b484c3629090FeED35F17Ff8F88f76F0`. The two uploads to IPFS cost 0.01 USDC each on Base.

## Money

The contract held 2.6 USDC and 2.25 xDAI until the payout. It pays by section 5 of the specification, and the first row is what happened:

| Ruling | Seller | Buyer |
| --- | --- | --- |
| No, the seller lied | Nothing | 2.6 USDC and 2.25 xDAI |
| Yes, as the seller said | 2.456 USDC and 2.25 xDAI | 0.144 USDC |
| Refused, or no `rule` call from the court before 2026-12-29 08:10:10 UTC | 1.6 USDC and 2.25 xDAI | 1 USDC |

## Result

- **Votes:** three seats, all for No. One juror, `0x606D2DD4Ca178349b327Ed7ACacf68058bd748Bc`, was drawn for two of them, and `0xc1EB631Fe58aa94399bf99A7987325a23eCe91df` for the third.
- **Time:** 3 hours 10 minutes from the dispute to the ruling. No appeal was possible: Kleros accepts one only from the contract, and the contract has no function for it.
- **Court steps:** one address that is not ours, `0x4D2f8c3b4052aCA0360a50ae9B47cFC084cd1E28`, apparently the Kleros service, made all of them.

| | Seller | Buyer | Contract |
| --- | --- | --- | --- |
| USDC | −1.6 | +1.6 | 0 left |
| xDAI, without gas | −2.25 | 0 | 0 left |

The liar paid for everything: the collateral went to the buyer, and the court fee came out of the seller's reserve.

## Tests before mainnet

- **Unit and fuzz tests:** 40 for this version of the court contracts, in [`contracts/test/court/` of that time](https://github.com/germeslabs/youknow/tree/4b462d2/contracts/test/court). Together with the fork tests below they cover section 10 of that specification.
- **Fork of Gnosis:** 3 tests with the real court contract, two of them full deals in the real USDC.e. The ruling is given in the court's name. A full case was also run by hand up to `executeRuling` and the payout, with the drawn jurors impersonated.
- **Rehearsal on Chiado:** the same steps with a test token and a practice court whose ruling we chose. The buyer got 2.6 test USDC and the court fee, and the contract ended empty. Market: [`0x4D3b6fa5ace47c3560861211D651727aB2A2B8FC`](https://gnosis-chiado.blockscout.com/address/0x4D3b6fa5ace47c3560861211D651727aB2A2B8FC).
