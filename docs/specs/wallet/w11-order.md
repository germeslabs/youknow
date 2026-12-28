# W11 · Verify purchase orders against Base Sepolia

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W01

**Downstream work** W12, W13

## Outcome

Turn an untrusted market quote into a checked, immutable purchase request or reject it before any call to a signer.

**Primary paths** `wallet/src/security/`, `wallet/src/market/`, `wallet/src/wallet/blockchain/`, `wallet/tests/orders/`

## Scope

Own the production TypeScript `ChainReader` and order validator in the Wallet Service. Use `viem` with ABI and deployments from `@youknow/shared`. Provide EOA, balance, authorization, entry, round and purchase reads to W09 and W13–W15. Keep the RPC endpoint and local spending cap in trusted configuration. Refuse signing if either is missing. Use W01's operation-store fake until W13 supplies the SQLite implementation.

Use `wallet/src/security/` and `src/market/`, a pinned deployment registry, trusted RPC and the [prepared order schema](https://github.com/germeslabs/youknow/blob/main/app/src/features/payments/domain/prepared-order.ts). Compare chain, market, entry, round, seller, commitment, sale window, available copies, envelope readiness, ownership, balance and price. Retrieve `envelopeReady` from the matching `get_round` entry. Verify seller, round and commitment against the chain. These fields are not part of the `prepare_buy` signing response. Never use the upstream `check` text as authority.

## Validation order

1. Parse the full entry reference and canonical positive decimal amount without floating point. Resolve the chain and market through a versioned local deployment list. Check block identity and freshness before accepting chain data. Detect a reorganization or address change by comparing the original entry identity.
2. Require a nonempty order ID and the same entry. Compare domain name `USDC`, version `2`, chain `84532` and token `0x036CbD53842c5426634e7929541eC2318f3dCF7e`. Compare the exact domain schema and ordered message fields from [the market](../../../app/src/features/payments/domain/order.ts). Require the pinned buyer as sender and approved market as payee.
3. Require equal positive quoted price, on-chain price and authorized amount. Apply all caps independently. Read USDC authorization state and consult the operation store for conflicts. Refuse a nonce beginning with `0xcd71e99d1542f232`.
4. Freeze the checked values for confirmation. Re-evaluate them after owner approval and immediately before first submission. A different quote requires new consent.

Test block-time boundaries independently. With 100 seconds until start and the longest allowed authorization, initial submission ends in 70 seconds while authorization ends in 95. Reject initial submission at second 80 and leave any earlier uncertain payment reserved.

## Implementation notes

[`order-validator.ts`](../../../wallet/src/security/order-validator.ts) decides and
[`chain-reader.ts`](../../../wallet/src/wallet/blockchain/chain-reader.ts) reads the chain, both in the Wallet Service.
[`orders.json`](../../../wallet/tests/vectors/orders.json) holds the examples. A test of the market runs them too.

- **Result.** The check is pure and takes its time only from the block. It returns a frozen order or a code without any
  text of the market. The signer gets data built again from the checked fields, never the object that the market sent.
- **Codes.** A difference in the order is `order_mismatch`. An honest market can also have a reason to refuse, and the
  agent has to act differently on it: `order_expired`, `price_too_high` for each of the three limits, `not_for_sale`,
  `already_bought`, `insufficient_balance`. A market outside the rules of the wallet is `policy_denied`, and a policy of
  another profile or address is `policy_unverified`.
- **Reading.** Every value is of one block, whose hash is read again afterwards. A block more than 30 seconds away from
  the local clock is refused, so a computer with a wrong clock cannot buy. The age is checked again after the reads,
  because a slow node could otherwise return an old snapshot. `paymentEvidence` and `reviewSpending` skip this second check:
  a confirmed payment stays confirmed, and a slow node must not leave a paid purchase unsettled. The public node takes 25 requests a second from
  one address: one snapshot needs about 7, and a refusal for this reason is `chain_unavailable`, which may be repeated.
- **Fresh node.** `validBefore` is limited by our own block time. When our node is a block behind the market's, a full
  300 second authorization looks too long and is refused. Read the chain after the quote and repeat with a newer block.
- **Checking again.** After consent and right before the first submission call `check` with a new snapshot and policy, and
  compare with `isSameOrder`. It covers the seller, the commit hash and the round, so an entry replaced by a
  reorganization needs a new consent.
- **Operations of this computer.** A repeated nonce and a second purchase of an entry are refused by the operation store
  (W13), which can do it in one transaction. The validator does not see them.
- **What became of a payment.** `paymentEvidence` gives the journal (W13) the facts of one payment and no conclusion: the
  state of its nonce, the transfer, the purchase, `accounted`, a return by the organizer, and the seller and commit hash
  that the entry has in the same block (`recorded`). `latest` can only confirm a purchase. To release an entry or to report a conflict ask for `safe`, which is up to about two minutes older. The node
  gives events of at most 200 blocks at once, so the block of a change is found by going back over the state in growing
  steps. It took 1.5 to 8 seconds, depending on the network. This needs a node that keeps old states. The public one has them for some weeks. An event that is not found is reported as such, never as "unused".
- **An address with an unknown past.** `reviewSpending` answers for W16 whether every payment of an address in a span of
  block time bought a forecast on a known market. It reads transfers of USDC and `ForecastBought`, and compares their sum
  with the balances at both ends, so an event that the node has left out is noticed. A payment that was sent back later is
  still `unexplained`. For 11 minutes, about 3300 blocks, it takes about three seconds at the public node.
- **Envelope readiness.** It comes from the entry in `get_round`, whose round, seller and commit hash have to match the
  chain. Whether the market really has the forecast is known only to the market, so this stays its promise.
- **What the signature does not say.** The buyer's signature names the payer, the market, the amount, the deadlines and the
  nonce, but not the entry. The check compares the entry of the quote, yet a dishonest market could use the signature for
  another entry at the same price, see [the backend](../backend.md). `paymentEvidence` then finds the transfer but no purchase of our entry.
- **Settings.** The service passes the address of the node and the owner's limit. Without an HTTPS address every read is
  refused, and a limit of zero allows no price.

## Acceptance tests

- [ ] Validate exact EIP-712 types and field order, `TransferWithAuthorization`, USDC v2 on 84532, pinned token, buyer, market and positive integer price against the contract, `maxPrice`, local cap and CDP cap. Reject mismatches with `order_mismatch`.
- [ ] Reject malformed, used, locally repeated or seller-tagged 32-byte nonces (#79). Check `validAfter = 0`, future `validBefore ≤ min(block time + 300, start − 5)` and `expiresAt = min(start − 30, validBefore)` using block time.
- [ ] Tests change each field independently and cover boundary seconds, stale RPC, a reorganized entry, an existing purchase and a quote expiring during approval. Share public test vectors with the market implementation.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
