# W15 · Open a purchased forecast and verify its proof

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W03, W12

**Downstream work** W16

## Outcome

Let `open_forecast(entry)` return a wait time or a verified forecast after the owner agrees to share it with the model. No new payment is involved.

**Primary paths** `wallet/src/wallet/service/`, `wallet/src/tools/`, `wallet/src/market/`, `wallet/src/security/`, `wallet/tests/open/`

## Scope

Keep both market calls, message construction and proof verification in the TypeScript Wallet Service. Reuse `openForecastMessage`, `hashForecast` and shared market constants from `@youknow/shared`. Accept both Bought and Refunded as evidence of a prior purchase. Rust enforces the separate disclosure approval and launches the CDP child. Only the service consumes the resulting signature.

Use `get_forecast({entry, buyer})` inside the service. Verify purchase and round start on-chain. For `sign`, reproduce [openForecastMessage](https://github.com/germeslabs/youknow/blob/main/shared/src/open-message.ts) byte for byte. Obtain separate disclosure consent, verify the personal signature and submit only entry, buyer, expiry and signature.

## Disclosure protocol

Use [the market challenge](../../../app/src/features/mcp/api/get-forecast.ts) and [delivery rules](../backend.md#5-delivering-a-forecast). Verify the exact UTF-8 sequence of six LF-separated lines, in order: `youknow open`, chainId, market, entryId, buyer and expiresAt. Lowercase both addresses and use decimal numbers. Require a future expiry and reject any trailing newline or additional data.

Verify a matching purchased entry and started round before requesting approval. Treat the returned proof fields as untrusted. Compare seller and round to chain data, check the asset count and ordering, and hash the raw probabilities and salt before clipping values or computing uncertainty. Compute the model response from verified fields, never the upstream summary.

Use an already purchased fixture so this work can proceed independently of W14. Cover a historical deployment that may no longer accept new payments. Assert no transfer signature or payment submission occurs.

## Checks in code

The checks are pure functions in [`wallet/src/security/opening.ts`](../../../wallet/src/security/opening.ts). Their cases are
in [`openings.json`](../../../wallet/tests/vectors/openings.json). Nothing calls them yet: the consent, the signature, the
two market calls and the tool are still to be built.

1. `checkPurchase` answers `wait` or `ready` from our own reading of the chain. The waiting time never comes from the market.
2. `checkOpening` builds the message itself and accepts only an equal one that ends 1 to 240 seconds after our block.
3. `canSendOpening` is asked with a new block after the consent and again before the signature is sent: the message has not
   ended and ends in at most 300 seconds.
4. `verifyForecast` compares round, seller and hash with the chain, hashes the raw values, and only then clips them.

- **Codes.** A changed message is `order_mismatch`. A message with a wrong time is `market_unavailable`, because the next one
  can be good. Any difference in the forecast is `forecast_mismatch`. A snapshot about something else, or a round that has not
  started in the snapshot of step 4, is `chain_unavailable`.
- **Fresh node.** Read the chain after each answer of the market. When our block is older than the market's, an honest
  message seems to be good for more than 240 seconds and is refused. Repeat with a newer block.
- **Older markets.** A market has to be in the deployments of `@youknow/shared` and in `openings` of the policy. It does not
  have to be in `payments`.
- **Assets.** The proof has no names of assets. The hash covers the order of the values, and the round on the chain says which
  asset each value is for. The list that the market has prepared is not used.
- **Extra fields.** An unknown field in the proof refuses the whole answer.

## Acceptance tests

- [ ] `wait` returns retry timing without approval or signing. Reject a changed line, address, whitespace, trailing newline or expiry outside the 240-second issuance and 300-second server windows. Test rejection and expired consent.
- [ ] For `open`, verify round, seller and asset order against the contract. Recompute [hashForecast](https://github.com/germeslabs/youknow/blob/main/shared/src/forecast.ts) with raw probabilities and salt before applying display rules. Any mismatch returns `forecast_mismatch` and no data.
- [ ] A verified result follows market clipping and uncertainty rules. Never forward the proof salt, raw wallet output or signature. Confirm a purchase from an older permitted deployment can still open.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
