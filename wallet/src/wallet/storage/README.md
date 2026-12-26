# Purchase journal

Part of the Wallet Service. It makes sure that two agents, a crash or a lost response cannot cause a second payment for the
same buyer and entry. Specification: [W13](../../../../docs/specs/wallet/w13-recovery.md). It implements `OperationStore`
with the SQLite of Node, `node:sqlite`, and adds `listUnresolved` and `close`.

It signs nothing, sends nothing and has no place for a signature, a credential or a forecast.

## For the caller

1. `openJournal` with `mayCreate: true` only while a wallet is set up for the first time. Later a missing journal is an
   error, because a new empty one would hide an open payment. Keep the file in a folder that belongs to the user alone.
2. The journal belongs to one process until `close` or its end. A second service gets `storage_unavailable`.
3. Call `recover` before anything else, then ask the chain about every operation it returns as `pending_verification`.
4. Send a signature only after `advance(id, "awaiting_consent", "submitted")` has returned `ok`. It checks the submission
   deadline too. After an error nothing may be sent.
5. A repeat of the same order and signature is allowed only in the process that has them in memory. If the market has never
   answered, the repeat may be the first delivery: check `canSubmit` again.
6. `done` and `failed` of the market both lead to `pending_verification`. The first is no proof, and the second does not
   invalidate the authorization.
7. Only `settle` reaches `verified`, `not_charged` and `conflict`. Give it `ChainReader.paymentEvidence`, `latest` for a quick
   confirmation and `safe` for the rest. If the read failed, do not call it.

## After a restart

| Last state | Next state | New payment |
| --- | --- | --- |
| `reserved`, `checked`, `awaiting_consent` | `cancelled` | Allowed, nothing was sent |
| `submitted`, `queued`, `sent` | `pending_verification` | Refused until the chain answers |

## What the chain decides

| Facts at one block | Result |
| --- | --- |
| Payment and purchase in one transaction | `verified` |
| Nonce unused, block time at or after `validBefore` | `not_charged` |
| Authorization cancelled, or the money returned by the organizer | `not_charged` |
| Money moved, but not to this market, not this amount, or without this purchase | `conflict` |
| Bought, but the entry with this id is another forecast or is gone | `conflict` |
| Anything else, also a missing event | No change, ask again |

`not_charged` and `conflict` are final and need a safe block. The balance of the wallet is not an input, because it changes
for other reasons too. All cases are in `tests/recovery/settlement.test.ts`.

## What it does not protect against

The mode of the file keeps other users out, not other programs of the same user. Such a program can read, change or delete
the journal, and without it a second payment is possible. Whether the agent can reach the file is a question for
[W02](https://github.com/germeslabs/youknow/pull/169), and without isolation nothing can be bought.
