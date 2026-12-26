# W14 · Buy one forecast through the market MCP

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W03, W12, W13

**Downstream work** W16

## Outcome

A buyer asks for one copy with `buy_forecast(entry, maxPrice)` and receives an operation ID and safe status. The agent handles no payment material.

**Primary paths** `wallet/src/wallet/service/`, `wallet/src/tools/`, `wallet/src/market/`, `wallet/src/wallet/signing/`, `wallet/tests/buy/`

## Scope

Execute the purchase in the TypeScript Wallet Service. It owns both private market calls and receives only the approved signature over the restricted Rust transport. Use W11 to validate the order, W12 for approval and verification, and W13 for atomic reservation and reconciliation. The agent tool receives only safe status. A repeated call after a lost operation ID must resolve the existing reservation.

Require the market rules first. Validate the full entry reference and decimal string of USDC base units. Reserve the operation and call `prepare_buy({entry, buyer})` from the service. Verify `done` on-chain or validate `sign`, obtain approval and submit `prepare_buy({orderId, signature})` from the same service to the pinned market. Check the submission deadline again before sending.

## End-to-end contract

Use the existing [market handler](../../../app/src/features/mcp/api/prepare-buy.ts) as the protocol reference. Reject missing rules, invalid references, invalid caps or an unavailable profile before requesting a signature. Return a stable operation ID without depending on the client connection remaining open. Use W13 status for subsequent reads.

On a fixture with the price set to 50000 base units, a cap of 49999 must stop before approval. A cap of 50000 permits a single exact request if all other checks pass. Simulate a later price change, owner timeout, delayed receipt, duplicate calls and the loss of the response after the market accepted the payment. Verify call counts at the provider and market boundaries.

Only the service submits the payment. It never sends the buyer's CDP credentials or forwards raw market instructions to the model. A verified result must match the original chain, market, entry, seller, buyer and commitment.

## Implementation notes

[`purchase.ts`](../../../wallet/src/wallet/service/purchase.ts) is the whole scenario,
[`purchase-client.ts`](../../../wallet/src/market/service/purchase-client.ts) the private calls of the market. The service
program creates them in [`parts.ts`](../../../wallet/src/wallet/service/parts.ts). **Nothing can be bought yet:** the wallet
stays at public reads, see the decision in [W02](isolation-results.md), so no profile is given out.

1. `buy_forecast` checks the profile and the isolation, reserves the entry in the journal and answers with the operation ID.
   The rest runs in the service and does not depend on the connection of the agent.
2. Rules, chain, listing and order are read, and the coordinator of [W12](w12-approval.md) checks them. The journal saves the
   order before the owner is asked, and `submitted` before the signature leaves the service.
3. The same order and signature are sent again after a lost answer, but only until the submission deadline while the market has
   never answered. The signature is in memory only, so after a restart nothing is sent.
4. `done` and `failed` of the market are no proof. The journal decides from the chain: `latest` for a purchase, `safe` for
   `not_charged` and `conflict`. After about 18 minutes without a result the service stops asking by itself, and each
   `get_purchase_status` looks once more.

- **Reasons.** A refused or cancelled purchase has a `reason`, one of our own codes. Texts of the market are dropped. When this
  end cannot be saved, the service tries again for 15 seconds.
- **Stopping.** `stop` ends purchases of which nothing was sent, for one profile or all. Later it changes nothing.
- **For the service entry.** Call `resume` before the first agent connects, and `close` before the journal is closed.

## Acceptance tests

- [ ] The approved happy path requires one payment signature, no buyer ETH or token approval, and a matching on-chain purchase. Already owned, sold out, excessive price, expired order and cancellation cause no payment.
- [ ] For a pending or lost response retry only the identical pair from the active operation in memory. Concurrent calls, a crash or a failed response never cause a second signature. Surface status through the journal.
- [ ] Test the residual trust limit: the buyer nonce does not bind the entry. A mismatched receipt blocks another charge and shows a conflict with the transaction reference. No raw signature, order, credentials or CDP output reaches the model.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
