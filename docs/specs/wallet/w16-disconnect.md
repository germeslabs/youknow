# W16 · Disconnect, erase and reconnect one profile

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W14, W15

**Downstream work** W18

## Outcome

Let an owner stop signing immediately or remove a single profile without losing sight of an outstanding authorization.

**Primary paths** `wallet/src/wallet/service/`, `wallet/src/wallet/storage/`, `wallet/desktop/`, `wallet/src/config/`, `wallet/tests/profiles/`

## Scope

The TypeScript Wallet Service owns the profile state machine and SQLite recovery records. Disable the profile durably before requesting native cleanup. The Rust host invalidates pending authorizations, stops the CDP child and erases the OS store entries when deletion is requested. Coordinate retries by generation. Neither process may re-enable a partially deleted profile on restart.

Add native settings actions with separate explanations for disconnect, local deletion and Coinbase revocation. Show any unresolved purchase first. Explain why the same address is needed to open a forecast and why local deletion cannot cancel an issued authorization or remove downloaded originals.

## Lifecycle cases

| Action | Persistent effect | Recovery |
| --- | --- | --- |
| Disconnect | Disabled generation, credentials retained | Re-select, reopen store, confirm address and policies |
| Delete | Disable first, invalidate pending operations, remove secrets, binding and caches | Reopen and verify absence, handle partial deletion explicitly |
| Import an address with no reliable history | No permission to spend immediately | Wait out the maximum authorization window, then reconcile independently |

Handle disconnect before signature, while a child is running and after transmission. Invalidate outstanding replies before releasing the old generation. Explain what remains outside the app, including original downloaded files and Coinbase access. Provide revocation guidance without changing unrelated keys. Avoid retaining secret material or silently recreating deleted profile state. Test deletion while the service is locked and a successful retry after restart.

## Acceptance tests

- [ ] Disconnect cancels approvals, ends active CDP processes, clears session data and stays disabled across restart. Credentials remain available only after explicit reactivation and fresh verification.
- [ ] Deletion disables first, removes that profile’s stored secrets, bindings and cache, then verifies absence after reopening the store. Partial failure returns `delete_pending`, remains disabled and supports retry. Other profiles stay intact.
- [ ] Test disconnect during approval and after submission. On reimport with no history, wait out the maximum previous signature window and reconcile spending and purchases before enabling another payment. Unresolved results require manual review.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.

## Implementation notes

The Wallet Service part is in `wallet/src/wallet/service/profile-lifecycle.ts`, its record in
`wallet/src/wallet/storage/profiles.ts` and its tests in `wallet/tests/profiles/`. The tests run the real lifecycle, signing
coordinator, purchases and journal. The credential store, the window, Coinbase, the market and the chain are stand-ins.

**Order of a disconnect.** The record says `disabled` first. Then running purchases and signatures end, every agent session
has to start again, and the native host withdraws the approvals and stops the signer. The answer lists the payments that may
still be charged. If the record cannot be written, everything is stopped anyway and the owner gets `storage_unavailable`,
because a restart would then connect the wallet again.

**Order of a deletion.** `delete_pending` is recorded first, then the same is stopped. The entries in
the agent clients are removed, the credentials are erased and the store is read again. The entries come first and do not depend
on the store: a Linux without a keyring or an unsigned app on a Mac has no store at all, and the agents must not keep the wallet
because of that. The keys do not wait for the entries either. Only when both are gone does the record lose the address. Any
failure leaves `delete_pending`, also after a restart, and the same action finishes it. An empty store is no proof: only a successful answer
of `eraseCredentials` is. If the deletion cannot be recorded, nothing is erased.

**What the window says.** `remaining` in the view is `credentials`, `client_entry` or `credentials_and_client_entry`, and `null`
after a restart. The page calls the keys deleted only after the store has confirmed it. When the store cannot be read and no
wallet is known, the settings offer to remove the entries of the agents and not to delete keys.

**Unfinished purchases.** Neither action writes to the journal. The chain settles an old payment without the credentials,
and the journal keeps the entry reserved, so an import of the same address cannot pay for it twice.

**After an import.** A new set of credentials or another address may not pay for 330 seconds of block time: 300 for the
longest signature and 30 for the distance of two nodes. After that no payment of this address in the journal may be
open, and the chain may show no payment that a purchase does not explain. Otherwise payments stay off with
`pending_verification` or `purchase_conflict`. Opening a bought forecast is free and does not wait. A reconnect of the same
credentials and address does not wait again.

**Damaged credentials.** When the store reports a set that it cannot read, the wallet is blocked with `storage_unavailable`
and no question to Coinbase. The view has `areKeysDamaged`, and the owner can import again or delete. The journal stays, and
payments wait as after any import. Without damage an import over existing credentials is refused.

**The record of the profile** is a file of its own next to the journal. It has public data only. If it is lost, the wallet
counts as not connected: the owner confirms the address again, and payments wait as after an import.

**In the running service** `parts.ts` connects the lifecycle with the signing coordinator, the purchases and the files in
`~/.youknow`. `profile.ts` only shows it to the window and the agents. A journal that is missing after a wallet was connected
blocks the wallet, because a new one could hide an open payment. The view lists the payments that can still be charged before
the owner disconnects or deletes, and `null` when the journal cannot be read.

**A reconnect keeps the generation**, because a generation is one imported set of credentials. The disconnect itself ends all
approvals and sessions of before, and the reconnect repeats every check.

**Open points**

- The native side of `removeBindings` is in #197. While an entry is left, also one that the owner has changed, the answer is
  `delete_pending`.
- On a computer that never gets a working store the deletion stays at `delete_pending`. Nothing can prove there that no key is
  left, for example of an import that was interrupted.
- Without a proof of the isolation (W02) `parts.ts` shows a ready wallet as blocked with `isolation_unverified`, and nothing gets a
  profile to pay or to sign with.
- After `purchase_conflict` there is no way to record the decision of a person, so payments stay off.
- Not run: the real credential stores, the real channel to the native host, macOS and Windows.
