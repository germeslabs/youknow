# Local wallet contract

Status: version 1. The interfaces, the protocol and the import boundaries are built and tested with stand-ins. There is no
wallet yet: nothing here has touched a credential, Coinbase, a native store or a signature. The tickets W02–W19 build it.

This file says what the programs of the local wallet may send to each other. The code of the contract is in
[`wallet/src/contracts/`](../../../wallet/src/contracts) and [`wallet/src/ipc/`](../../../wallet/src/ipc). The requirements
are in [W01](w01-foundation.md), the formats of the market in [mcp.md](../mcp.md).

## 1. Programs

| Program | Language | Sources | Never gets |
| --- | --- | --- | --- |
| Agent stdio server | TypeScript, Node 26 | `src/server/`, `src/tools/`, `src/market/public/` | Credentials, signatures, files, child processes |
| Page of the setup window | React in Tauri 2 | `desktop/src/` | File contents, the right to approve, a shell |
| Desktop service | Rust | `desktop/src-tauri/`, `desktop/crates/` | Endpoints, texts to sign or commands from a model |
| CDP child process | Pinned Coinbase CLI | started by the service | Requests of the agent, our environment, other profiles |

`src/security/`, `src/wallet/`, `src/market/service/` and `src/contracts/service/` belong to the service. They are TypeScript
today: types, reference logic and test vectors. **Before any of it guards a real signature, it has to run inside the trusted
service**: ported to Rust and checked with the same vectors, or as a privileged helper that W02 has assessed.

## 2. Tools

Eight tools, defined with strict schemas in `src/contracts/public/tools.ts`. The agent server answers `get_rules`,
`list_rounds` and `get_round` itself, without the desktop app. The service answers `setup_wallet`, `get_wallet`,
`buy_forecast`, `get_purchase_status` and `open_forecast`.

- An unknown field in an answer of the market to a public read is dropped, so that a new field on the site does not break
  installed copies. A known field that is wrong or missing refuses the answer. Orders and proofs stay strict.
- An unknown argument is refused. No argument takes an address, a path, an approval, a signature, a text to sign or an endpoint.
- Money is a string of USDC base units, time is in Unix seconds, probabilities are in basis points.
- `buy_forecast` answers as soon as the operation is reserved. A repeat for the same entry returns the same operation, so an
  agent that lost the answer finds it again and cannot pay twice.
- A refusal is `{ "error": { "code", "message", "retryAfterSeconds" } }`, as on the market. The codes and all texts are in
  `src/contracts/public/errors.ts`. The service sends only the code.

## 3. Protocol, version 1

The agent opens a private local connection: never a TCP port. How it is found on each system is a matter of W04.

**Frame.** The length of the text in 4 bytes, big-endian, then JSON in UTF-8. At most 64 KiB. An empty or longer frame and
text that is not JSON close the connection.

**Request.** `{ "v": 1, "id", "op", "session", "payload" }`. `id` is 32 random hexadecimal digits and is used once.

**Response.** `{ "v": 1, "id", "op", "ok": true, "result" }` or `{ "v": 1, "id", "op", "ok": false, "error": { "code" } }`.

1. The first request is `hello` with `installationId` and `profileId`, without `session`. The service asks the operating
   system who the peer is. These ids name what the peer wants and prove nothing. The answer has a `session` and the
   `generation` of the profile.
2. Each later request carries the `session`, which works only on its own connection. Otherwise the answer is `unbound`.
3. The operations are the five wallet tools and `cancel`, which names the `requestId` to stop. The answer to the stopped call
   itself says whether it came in time: `cancelled`, or its usual result once a signature may have left the service.
4. Another version gets `unsupported_version`, and the connection closes. A repeated `id` closes it without an answer.
5. All schemas are strict in both directions. The service checks each answer, also a refusal, before sending it, and sends
   `internal` instead of one with an extra field. The agent hangs up on such an answer and passes on nothing.
6. When the connection is lost, open calls end: `buy_forecast` with `pending_verification`, because its outcome is unknown,
   the others with `service_unavailable`.

A strict schema stops extra fields and wrong forms. It cannot see that a 32-byte value in `txHash` is something else, so the
service must build every answer from checked fields.

`wallet/tests/vectors/ipc-v1.json` has frames and messages that every implementation must accept or refuse.
`wallet/tests/support/reference-service.ts` shows the behavior of the service end. It is a test peer, not the product.

## 4. States

`src/contracts/public/states.ts` has the states and the allowed moves of a profile and of a purchase.

```mermaid
stateDiagram-v2
  [*] --> reserved
  reserved --> checked
  checked --> awaiting_consent
  awaiting_consent --> submitted: saved before the signature leaves
  submitted --> queued
  queued --> sent
  sent --> verified
  submitted --> pending_verification: lost answer or restart
  queued --> pending_verification
  sent --> pending_verification
  pending_verification --> verified
  pending_verification --> not_charged: ended unused, proven by the chain
  pending_verification --> conflict: a person decides
```

Until `submitted` a purchase can end as `refused` or `cancelled`, and nothing was sent. After it no new authorization for the
same entry may be made. Only `refused`, `cancelled` and `not_charged` free the entry.

**Two deadlines.** The market accepts a payment until `min(start − 30, validBefore)`. The signature itself is good while the
block time is below `validBefore`, at most `min(block time + 300, start − 5)`. With 100 seconds to the start they are 70 and
95 seconds away. At second 80 a new payment is refused, and an earlier one can still be charged, so it keeps its reservation.
The cases are in `wallet/tests/vectors/deadlines.json`.

## 5. Interfaces of the service

In `src/contracts/service/`. Expected refusals are values, never exceptions.

| Interface | Built in | Stand-in in `tests/support/` | Tested in |
| --- | --- | --- | --- |
| `MarketClient` | W03 | an in-memory market of W03 | W03 |
| `MarketService` | W14, W15 | `fakeMarketService` | W14, W15 |
| `WalletService` | W04 | `fakeWalletService`, `serveReference` | `tests/ipc/channel.test.ts` |
| `SecretStore` | W05–W08 | `fakeSecretStore` | `tests/contracts/public.test.ts` |
| `PlatformGuard` | W02, W06–W08 | `fakeGuard` | `tests/ipc/channel.test.ts` |
| `WalletProvider` | W09, W12 | `fakeWalletProvider` | W09 |
| `PolicyVerifier` | W10 | `fakePolicyVerifier` | W10 |
| `ChainReader` | W11 | `fakeChainReader` | W11 |
| `OrderValidator` | W11 | `fakeOrderValidator`, which checks only `maxPrice` | W11 |
| `ApprovalService` | W12 | `fakeApprovalService` | `tests/contracts/public.test.ts` |
| `OperationStore` | W13 | `fakeOperationStore` | `tests/contracts/deadlines.test.ts` |

`CheckedOrder`, `CheckedOpening` and `Approval` can be made only by their own service in typed code, and
`WalletProvider` signs nothing but an `Approval`.

One vault implements `SecretStore` for all systems. An adapter for macOS, Windows or Linux only keeps named values, so all
three share the staging, the generations and the switch to a new set.

## 6. Boundaries

`wallet/tooling/boundaries.ts` lists what the agent and the page may be made of: folders, packages and Node modules. It is a list
of what is allowed, so a new privileged folder is out of reach from the start. A test follows all imports, also re-exports,
types and dynamic ones, and the build of the agent fails when the finished file contains a module from elsewhere. Fixtures
that break the rules prove that both checks work. The page of the window uses the same plugin in its own build.

The check covers our own files. It does not inspect the code of allowed packages, and it is no protection against a changed
program on the computer: that is W02 and W18.

## 7. Targets

Proposed, none is supported yet. W02 and W18 may change them, and W19 decides about support.

| | Proposed | Checked today |
| --- | --- | --- |
| macOS | 14 or later, Apple silicon and Intel, signed and notarized `.dmg` | no |
| Windows | 11, x64, signed installer | no |
| Linux | Ubuntu 24.04, x64, a desktop session with Secret Service, `.deb` | TypeScript part only |
| Clients | Codex and Claude Code. W02 records their versions | no |

A release needs an Apple Developer ID and a Windows signing certificate. The project has neither yet.
