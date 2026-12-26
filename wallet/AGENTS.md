# Wallet guide

Read [the local contract](../docs/specs/wallet/local-contract.md) and the specification of your ticket in
`docs/specs/wallet/` before changing code. The wallet guards somebody's money: when in doubt, refuse and allow only reads.

1. The agent process and the page of the window are untrusted. What they may import is listed in `tooling/boundaries.ts`.
   Never widen the list only to make a build pass: that is a security decision for the review.
2. Import nothing from `app/` or `worker/`. Deployments, ABIs, nonce tags and hashes come from `@youknow/shared`.
3. No classes. Pass dependencies as arguments, also the clock: only an adapter reads the time, the network or the system.
4. Expected refusals are `Result` values with a code from `src/contracts/public/errors.ts`. Never pass on the text of an
   error of the store, of Coinbase or of the market: it may hold a secret or an instruction to the model.
5. Schemas are strict. A new field needs a change of the contract, its vectors and its document in one pull request.
6. The service is TypeScript, and Rust does only native work: do not write a second copy of a rule in Rust. No message to
   TypeScript may carry a credential.
7. Both channels have another end in Rust. Change `tests/vectors/` together with `src/ipc/`, and raise the version when an
   old peer would misunderstand the change.
8. Tests use only made-up markers such as those in `tests/support/fakes.ts`. No real credential, signature, payment or call
   to Coinbase without a separate approval of the owner, and never in CI.
9. The agent server writes to stdout only MCP messages.
10. Say what was not checked. Support for a system is claimed only after W19.

Run `pnpm --filter @youknow/wallet validate` before finishing.
