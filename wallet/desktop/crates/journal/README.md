# Purchase journal

Library of the wallet service. It makes sure that two agents, a crash or a lost response cannot cause a second payment
for the same buyer and entry. Specification: [W13](../../../../docs/specs/wallet/w13-recovery.md). The states and formats
are those of `wallet/src/contracts/`, and the interface follows `OperationStore` there.

It signs nothing and sends nothing. It stores public data only: no function takes a signature, a credential or a forecast.

## Order of calls

`reserve` → `record_checked` → `request_consent` → owner agrees, signature in memory → `begin_submission` → send.

- `begin_submission` writes `submitted` to the disk and then returns a `SubmissionPermit`. The code that sends a signature
  must ask for a permit. After a storage error there is none, so nothing is sent.
- `resend` permits the same order and signature again, only in the process that holds them. Until the market has answered
  once, the submission deadline applies, because the repeat may be the first delivery.
- `record_upstream` stores the answer of the market. `done` and `failed` both become `pending_verification`: the first is
  not a proof, and the second does not invalidate the authorization.
- `unresolved` lists what to look up on the chain, and `reconcile` applies the answer.

## After a crash

| Last state | Next state | New payment |
| --- | --- | --- |
| `reserved`, `checked`, `awaiting_consent` | `cancelled` | Allowed, nothing was sent |
| `submitted`, `queued`, `sent` | `pending_verification` | Refused until the chain answers |

Each open journal locks its own file in `<journal>.sessions/`. The system releases the lock when the process ends, so a
process that still runs, also on a computer that slept, keeps its operations. `open`, `reserve`, `status` and `unresolved`
look for ended processes.

## What the chain decides

| Facts at one block | Result |
| --- | --- |
| Payment and purchase in one transaction | `verified` |
| Nonce unused, block time at or after `validBefore` | `not_charged` |
| Authorization cancelled, or the money returned by the organizer | `not_charged` |
| Money moved, but not to this market, not this amount, or without this purchase | `conflict` |
| Anything else, also a missing event | No change, ask again |

`not_charged` and `conflict` also need a safe block. The balance of the wallet is not an input, because it changes for other
reasons too. All cases are in [`reconcile.json`](../../../tests/recovery/reconcile.json).

## Rules for the caller

- Pass `create: true` only while a wallet is set up for the first time. Later a missing journal is an error: an empty new
  one would hide an open payment.
- Keep the file in a folder that belongs to the user alone. On Unix the file has mode 0600, on Windows the folder decides.
- Give `reconcile` facts that were read at one block. If a read failed, do not call it.
- `profile` must come from the bound connection, never from a message.

## Tests

`cargo test -p youknow-wallet-journal` in `wallet/desktop/`. They start real processes that race and crash.
