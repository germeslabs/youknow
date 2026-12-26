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

## Acceptance tests

- [ ] Validate exact EIP-712 types and field order, `TransferWithAuthorization`, USDC v2 on 84532, pinned token, buyer, market and positive integer price against the contract, `maxPrice`, local cap and CDP cap. Reject mismatches with `order_mismatch`.
- [ ] Reject malformed, used, locally repeated or seller-tagged 32-byte nonces (#79). Check `validAfter = 0`, future `validBefore ≤ min(block time + 300, start − 5)` and `expiresAt = min(start − 30, validBefore)` using block time.
- [ ] Tests change each field independently and cover boundary seconds, stale RPC, a reorganized entry, an existing purchase and a quote expiring during approval. Share public test vectors with the market implementation.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
