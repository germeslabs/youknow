# W10 · Check effective Coinbase policies before signing

The check is written in `wallet/src/wallet/policies/` and tested on examples built from the schemas of Coinbase. No real
project has been read yet: see [Open until a live check](#open-until-a-live-check).

**Ready for acceptance after** W09

**Downstream work** W12

## Outcome

Block signing until the service can prove that the active project and account rules restrict the chosen buyer.

**Primary paths** `wallet/src/wallet/policies/`, `wallet/src/wallet/providers/coinbase/`, `wallet/tests/policies/`

## Scope

Implement the policy evaluator in the TypeScript Wallet Service under `wallet/src/wallet/policies/`. Consume typed responses from the W09 client. Pass only the approval context and policy revision to the Rust host for binding. Keep policy interpretation in one place. Discover all applicable policies, check their actual attachment and active status, and document the minimal read and signing privileges. Allow only the approved test USDC transfer to pinned markets within a per-purchase cap and the full six-line opening message for an eligible market. Keep old purchase openings independent from permission to pay a new market.

## Decision table

| Effective evidence | Required behavior |
| --- | --- |
| Verified project and account attachments, active rules and exact approved scope | Return a typed decision bound to address, market, action, cap and policy revision |
| Missing permissions, unknown operation, paused rule, insufficient evidence, stale revision or changed address | Invalidate the decision and refuse locally |
| Overlapping deny and allow | Refuse the affected operation |
| Explicit provider refusal | Preserve the refusal class without forwarding sensitive provider text |
| Market retired for payment | Permit only eligible openings under the separate disclosure policy |

Verify whether `cdp_policy_engine_policies_get` plus the selected account actually establishes all active project and account constraints. If further read permissions are needed, document the minimum and keep signing disabled until established. Never retrieve an admin key or alter policies. Re-read before each signature. The per-payment limit is not a daily budget.

Use fake responses in CI. In a dedicated owner-authorized environment require evidence that Coinbase itself rejects the disallowed test cases, rather than merely observing local validation failure. A generic expiration error is insufficient proof.

## How the check works

`createPolicyVerifier` implements `PolicyVerifier` of W01 and runs in the TypeScript Wallet Service. Only this code
interprets policies. The Rust host gets the revision as a part of the approval that it binds, and never the rules.

**How Coinbase decides**, from its [policy overview](https://docs.cdp.coinbase.com/wallets/security-and-policies/policy-engine/overview.md)
and the API description inside `@coinbase/cdp-cli` 2.0.182:

- The policy of the project goes first. The one of the account counts only if no rule of the project matches. So an
  account cannot take back what the project accepts.
- Inside a policy a matching reject wins over an accept, in any order.
- An operation that no rule names is **accepted**. An operation with rules, none of which match, is refused.
- A paused policy is skipped as if it were not attached.

**What is read.** `readPolicies` returns `{ account, project, attached }`, the objects of the API without changes:

| Part | Tool | Why |
| --- | --- | --- |
| `account` | `cdp_evm_accounts_get` | Its `policies` has the ids of both the project and the account policy |
| `project` | `cdp_policy_engine_policies_list` with `scope=project`, all pages | A second look at the project policy. The two have to be equal |
| `attached` | `cdp_policy_engine_policies_get` for every id | Scope, status and rules |

`cdp_policy_engine_policies_get` alone is not enough: it does not say what the policy is attached to.

**When the evidence is enough.** Every point has to hold, otherwise the answer is `policy_unverified`:

1. Every field and rule has a known form, and the address is the chosen one.
2. The two reads agree, and there is at most one policy of each scope. Every one of them says `active`.
3. Raw hashes, transactions (signing and sending) and user operations each have a rule, and no rule accepts them, not
   even in part.
4. Every rule that accepts typed data allows only `TransferWithAuthorization` of the pinned USDC, to markets of this
   repository, with a limit on `value` of at most 5 USDC. The payees do not count in a rule whose `from` leaves out the
   chosen buyer: it cannot move the money of this buyer.
5. Every rule that accepts a message has exactly the pattern that `openingPattern` makes for a market of this repository.
   A pattern such as `^youknow open` is too wide.

`pinMarkets` takes the markets from `shared/src/deployments.json`. It returns nothing when the current market is not on Base
Sepolia, the only chain of the first release, so there is nothing to check a policy against.

**What the scope says.** Payments need an accept for the current market. Openings need one for any market of the list in
`shared/src/deployments.json`, so they go on after a market is retired. A reject that could touch a payment removes that
market, and any reject of messages stops the openings, also when Coinbase itself would let an accept of the project win.
If nothing is left, the answer is `policy_denied`.

A rule for a market that takes no new payments still passes, but the scope leaves it out. Coinbase would sign such a
payment, up to the limit of that rule. Only our own check of the scope refuses it, so the owner should remove the rule when
a market is retired.

**Before a signature** `confirmScope` reads everything again. The revision is a hash of the address, the policies and the
pinned values. If it differs from the one that the owner agreed to, nothing is signed, even if the new rules allow it.
A rule can still change between this read and the signature. Then the rules of Coinbase decide, not ours.

`refusalOfSigning` takes only the `errorType` of Coinbase: `policy_violation` is `policy_denied`. The text is dropped.

## Rules for a buyer

[`wallet/tests/policies/buyer-policy.json`](../../../wallet/tests/policies/buyer-policy.json) is a policy that passes. The
owner creates it outside the app, with a key that is not given to the wallet. A new deployment needs new rules.

- Use a CDP project of its own for buyers. A project whose policy lets agents send transactions, as sellers may need, does
  not pass, and rules of the account cannot fix it.
- The limit is for one payment. Coinbase has no daily limit here, so keep little money in the wallet.

**Permissions.** The three reads need only what Coinbase calls `accounts:read@entity`. The wallet never needs the scopes
`policies#manage` and `accounts#export`, and its key must be created without them.

## What the rules cannot prove

- **The scopes of the key.** No read shows whether the key may export accounts or manage policies. The owner has to
  create it without these scopes. `WalletProvider` has no method for either.
- **Operations without a policy rule.** The API can also create an EIP-7702 delegation and move money in and out of
  lending vaults for an EVM account. Its description names no policy operation for them, so the rules may not stop them.
  They need the Wallet Secret, which only the signing process gets, and that process may call only the two signing tools.
- **The chain of a payment.** A rule can check the contract and the message, but not `chainId` of the domain.
  `OrderValidator` checks it.

## Open until a live check

The owner runs this in a separate test project, never in CI and never with a funded account:

1. Read a real account and confirm that it has the field `policies` with the project policy in it, that an active policy
   says `status`, and that no unknown fields appear. Until then a difference refuses everything, which is the safe side.
2. Create the rules above and ask Coinbase to sign, with `validBefore` in the past: a wrong payee, 5000001 units,
   an opening with a changed line and a raw hash. Each has to end with `policy_violation`. `authorization_expired` or
   `invalid_request` proves nothing.
3. Ask for an allowed payment, also expired, and for an allowed opening. Both have to be signed. This shows that the
   criterion with the type of the payment works as written.
4. Try the delegation and lending calls on an account without money, and record whether a policy stops them.
5. Save the answers without ids and addresses as examples for the tests.

## Acceptance tests

- [x] Test missing or paused rules, unknown schemas, conflicting rejects, unreadable project policy, excess amount, extra payee and address changes. Fail with `policy_unverified` when evidence is insufficient and `policy_denied` on actual refusal.
- [ ] Confirm that raw hash, transaction signing, sending, export and policy administration are unavailable to the buyer. Do not infer rejection from a missing rule. Keep administrative setup outside the app. The rules are tested; the scopes of the key and the live refusal are open.
- [x] Document a separate authorized test-project check for independent CDP refusal of a wrong recipient, excessive amount, altered message and raw hash. Use only expired payment fixtures and verify refusal codes. No live access in CI.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
