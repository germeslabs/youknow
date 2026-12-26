# Kleros case 1162: a false answer about an hourly ETH round

The second deal judged on Gnosis mainnet with real money, on 2026-12-26, and the first on the current version of `CourtMarket`. It copies what youknow sells: a forecast for one hourly round of ETH, bought before the round starts. The rules are in the [court market specification](../../specs/court-market.md).

**Result:** the jurors of the Kleros court 21, xDai Agentic Court (Fast), ruled No, three votes to none. The seller lost the whole collateral, and the buyer got back the price and the court fee and received the collateral.

**This is a test.** Both the seller and the buyer are ours. A script prepared each step and a person signed it. We had decided in advance that the seller would answer Yes. The prices were already known when the answer was sent, so it was false on purpose. The question file tells the jurors that it is a test and that both sides are one team. It does not say that the false answer was deliberate. The jurors are not ours: we have no stake in this court and do not vote.

## Links

| What | Where |
| --- | --- |
| Case in the Kleros court | [court.kleros.io/100/cases/1162](https://court.kleros.io/100/cases/1162) |
| Stages and votes | [klerosboard.com/100/cases/1162](https://klerosboard.com/100/cases/1162) |
| Contract | [`0xC08AAf8035da106d5533643D7c226037c1416266`](https://gnosisscan.io/address/0xC08AAf8035da106d5533643D7c226037c1416266), deal 1 |
| Verified source | [Sourcify](https://repo.sourcify.dev/100/0xC08AAf8035da106d5533643D7c226037c1416266), exact match |
| Question for the jurors | [IPFS](https://cdn.kleros.link/ipfs/QmRHfBmhq86XEqV98qowzdEa4EvZjEiWuv2Lq3UiBH73FQ), copy in [question.json](question.json) |
| Buyer's evidence | [IPFS](https://cdn.kleros.link/ipfs/QmZy4Lzuat3ANANnDrbfPqKGrxVHxzKhn5LX7N54WsHhPw), copy in [evidence.json](evidence.json) |

## The dispute

- **Question:** was the price of ETH in US dollars higher at 12:55:00 UTC than at 12:00:00 UTC?
- **Forecast:** 70% for Yes, sold for 1 USDC with 1.6 USDC of collateral.
- **What happened:** ETH opened the minute of 12:00 at 1572.26 and the minute of 12:55 at 1572.10 on Coinbase. The correct answer is **No**.
- **What the seller stated:** **Yes**, without evidence.
- **What the buyer did:** paid 2.25 xDAI to the court and submitted both prices with links for checking them.

Check the prices on Coinbase, where the opening price is the fourth number in the row: [start](https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=60&start=2026-12-26T12:00:00Z&end=2026-12-26T12:01:00Z), [end](https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=60&start=2026-12-26T12:55:00Z&end=2026-12-26T12:56:00Z).

`YouKnowMarket` settles such rounds by Pyth and needs no court. Here the round is an example of a result that the jurors can check in a minute. The question names Coinbase because its price history is open to everyone.

## Transactions

Times are in UTC. The seller is `0xB780e2A339291B8AA2Cbeb52252facE2793905a7`, the buyer is `0xFC041e11cfBaC74b6b8C7D54e4BFCB633498ef78`.

| Time | Step | Who | What moved | Transaction |
| --- | --- | --- | --- | --- |
| 11:42:25 | Deploy | Seller | Nothing | [`0x1131c911…`](https://gnosisscan.io/tx/0x1131c91136d10c6d71c6cbe9e9bf10d34cc2f453b12fe4287a195896b7037f9f) |
| 11:49:40 | Offer | Seller | 1.6 USDC and 2.25 xDAI to the contract | [`0x6a5f9917…`](https://gnosisscan.io/tx/0x6a5f991712a193a6085b59358558af7b3a55bc51c6deb3a33d13db23190acd1e) |
| 11:50:50 | Purchase | Buyer | 1 USDC to the contract | [`0x9caa7741…`](https://gnosisscan.io/tx/0x9caa77419ba541657fc5930f024a42244f50b05f32c5610740f79d3ab76a46b9) |
| 13:04:35 | False answer | Seller | Nothing | [`0xc01f6afd…`](https://gnosisscan.io/tx/0xc01f6afd7a3989580a04983766dec95556853ca2e38dd00f77071cad338f547f) |
| 13:05:45 | Dispute | Buyer | 2.25 xDAI to the court | [`0x99144ac9…`](https://gnosisscan.io/tx/0x99144ac9b8787474b2607e68843d74d17d0b9ff2db5685eede4ffab992247768) |
| 15:00:15 | Ruling delivered | Not us | Nothing | [`0xc84d424d…`](https://gnosisscan.io/tx/0xc84d424d40b85f7c24a9a5f8eb332058d9b8effc8b301a6449a00a50dde21b51) |
| 15:02:25 | Payout in USDC | Sent by the buyer | 2.6 USDC to the buyer | [`0x75ded768…`](https://gnosisscan.io/tx/0x75ded7686f56fd6360cdb327bc41812f81371ed78ecc10b6d16301400dddf2d0) |
| 15:02:30 | Payout in xDAI | Sent by the buyer | 2.25 xDAI to the buyer | [`0x62e6fd02…`](https://gnosisscan.io/tx/0x62e6fd02b7e905a0e76ed76ec3e681dfee624ce0f5c5b7457340c5d4e973ee3a) |

The offer and the purchase each had an `approve` transaction for USDC before them. Foundry's records of our nine transactions are in [`contracts/broadcast/CourtDeal.s.sol/100/`](../../../contracts/broadcast/CourtDeal.s.sol/100/). USDC here is USDC.e, `0x2a22f9c3b484c3629090FeED35F17Ff8F88f76F0`.

## Money

The contract held 2.6 USDC and 2.25 xDAI until the payout. It pays by section 5 of the specification, and the first row is what happened:

| Ruling | Seller | Buyer |
| --- | --- | --- |
| No, the seller's answer was false | Nothing | 2.6 USDC and 2.25 xDAI |
| Yes, as the seller said | 2.276 USDC and 2.25 xDAI | 0.324 USDC |
| Refused, or no ruling before 2026-12-29 13:05:45 UTC | 1.6 USDC and 2.25 xDAI | 1 USDC |

## Result

- **Votes:** three seats, all for No, held by three different jurors: `0x606D2DD4Ca178349b327Ed7ACacf68058bd748Bc`, `0x62B32641C9Ed3C833d1afF43FF4598A12C26f2F4` and `0x245314a76FC9b8e48Fea7Abb3B9B07E34E13d8C6`. The first of them also voted in case 1159.
- **Time:** 1 hour 54 minutes from the dispute to the ruling.
- **Court periods:** other people's addresses moved the case through all of them. We sent no transaction to the court except the dispute.

| | Seller | Buyer | Contract |
| --- | --- | --- | --- |
| USDC | −1.6 | +1.6 | 0 left |
| xDAI, without gas | −2.25 | 0 | 0 left |
