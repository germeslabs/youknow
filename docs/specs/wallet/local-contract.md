# Local wallet contract

Status: version 1. The interfaces, the protocol and the import boundaries are built and tested with stand-ins. There is no
wallet yet: nothing here has touched a credential, Coinbase, a native store or a signature. The tickets W02–W19 build it.

This file says what the programs of the local wallet may send to each other. The code of the contract is in
[`wallet/src/contracts/`](../../../wallet/src/contracts) and [`wallet/src/ipc/`](../../../wallet/src/ipc). The requirements
are in [W01](w01-foundation.md), the formats of the market in [mcp.md](../mcp.md).

## 1. Programs

| Program | Language | Sources | Never gets |
| --- | --- | --- | --- |
| Agent stdio server, `dist/agent.js` | TypeScript, Node 26 | `src/server/`, `src/tools/`, `src/market/public/` | Credentials, signatures, files, child processes |
| Wallet service, `dist/service.js` | TypeScript, Node 26 | `src/wallet/`, `src/security/`, `src/market/service/` | Credentials, child processes, the right to approve |
| Native host | Rust, Tauri 2 | `desktop/src-tauri/`, `desktop/crates/` | Rules of the market, policies, the journal |
| Page of the setup window | React in Tauri 2 | `desktop/src/` | File contents, the right to approve, a shell |
| CDP child process | Pinned Coinbase CLI | started by the host | Requests of the agent, our environment, other profiles |

The service decides: orders, policies, the journal, submission and proofs. The host does only what needs the operating system:
the window, the import of a file, the credential store, proof of who is on the other end, the consent of the owner, and the
start of the service and of the CLI. No TypeScript program ever receives a credential. There is no second copy of the
service in Rust.

| Folder of the service | Content | Built in |
| --- | --- | --- |
| `src/wallet/service/` | Start, the two channels, profile, purchase | W04, W14 |
| `src/wallet/storage/` | Journal in SQLite | W13 |
| `src/wallet/signing/` | Consent, last checks and signature, in this order | W12 |
| `src/wallet/blockchain/` | `ChainReader` | W11 |
| `src/wallet/providers/coinbase/` | MCP client of the CLI | W09 |
| `src/wallet/policies/` | Coinbase policies | W10 |
| `src/security/` | Order and opened forecast | W11, W15 |
| `src/market/service/` | Private calls to the market | W14, W15 |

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

## 3. Channel of the agent, version 1

The agent opens a private local connection to the native host: never a TCP port. How it is found on each system is a matter
of W04. The host proves who the peer is and carries the messages to the service, which answers them.

**Frame.** The length of the text in 4 bytes, big-endian, then JSON in UTF-8. At most 64 KiB. An empty or longer frame and
text that is not JSON close the connection.

**Request.** `{ "v": 1, "id", "op", "session", "payload" }`. `id` is 32 random hexadecimal digits and is used once.

**Response.** `{ "v": 1, "id", "op", "ok": true, "result" }` or `{ "v": 1, "id", "op", "ok": false, "error": { "code" } }`.

1. The first request is `hello` with `installationId` and `profileId`, without `session`. The host asks the operating
   system who the peer is. These ids name what the peer wants and prove nothing. The answer has a `session` and the
   `generation` of the profile. Only one binding attempt is allowed per connection. A second `hello` gets `unbound`,
   even while the first is pending. If verification fails, the service sends the refusal and closes the connection.
   A verification that finishes after closure cannot establish a session.
2. Each later request carries the `session`, which works only on its own connection. Otherwise the answer is `unbound`.
3. The operations are the five wallet tools and `cancel`, which names the `requestId` to stop. The answer to the stopped call
   itself says whether it came in time: `cancelled`, or its usual result once a signature may have left the service.
4. Another version gets `unsupported_version`, and the connection closes. A repeated `id` closes it without an answer.
   In both cases the service ignores all later frames, including those in the same batch.
5. All schemas are strict in both directions. The service checks each answer, also a refusal, before sending it, and sends
   `internal` instead of one with an extra field. The agent hangs up on such an answer and passes on nothing.
6. When the connection is lost, open calls end: `buy_forecast` with `pending_verification`, because its outcome is unknown,
   the others with `service_unavailable`.

A strict schema stops extra fields and wrong forms. It cannot see that a 32-byte value in `txHash` is something else, so the
service must build every answer from checked fields. On both channels the service serializes the result of schema
validation. It never reads the handler's original object again to send the answer.

`wallet/tests/vectors/ipc-v1.json` has frames and messages that both ends must accept or refuse.
`wallet/src/wallet/service/serve-agent.ts` is the end of the service.

## 4. Channel to the native host, version 1

The host starts `dist/service.js` and speaks with it over its standard input and output. The code is in `src/ipc/host/`, and
neither the agent nor the page can import it. Frames are the same, up to 4 MiB, because a list of the tools of the CLI is long.

**Request.** `{ "v": 1, "id", "binding", "op", "payload" }`. **Response.** the same head with `"ok": true, "result"` or
`"ok": false, "error": { "code" }`. Both sides ask and answer.

1. The first message is `start` from the host. Its `binding`, 64 random hexadecimal digits, stands in every later message of
   both directions, so a message of an earlier start is refused.
2. Another version, another binding, a request before `start`, a second `start`, a repeated `id`, an unknown answer and an
   answer that breaks its schema end the channel. All open calls then get `service_unavailable`.
3. An unknown operation, a wrong field or a credential in a payload is refused too.

| Service asks the host | For |
| --- | --- |
| `publish_view`, `show_window` | The window. The host checks the view against the schema of the page |
| `readiness` | Whether isolation is proven for this connection. Otherwise only reads |
| `credential_state`, `import_credentials`, `commit_credentials`, `erase_credentials` | The store. Answers have only the generation, the address, whether the keys are damaged or old ones are left, and an error code |
| `remove_bindings` | Our entry in the settings of Codex and Claude Code |
| `request_approval`, `withdraw_approvals` | One decision of the owner about one request |
| `open_cdp`, `cdp_exchange`, `close_cdp` | The CLI for one purpose, one message and its answer at a time |
| `agent_send`, `agent_close` | The connection of an agent |

| Host asks the service | For |
| --- | --- |
| `start`, `stop` | The life of the service |
| `agent_opened`, `agent_message`, `agent_closed` | An agent. `client` is null when the host could not prove it: then only setup and status work |
| `invalidate` | The store was locked, or the user or the profile changed. All approvals and checks are void |
| `window_action` | A button of the window, with the generation that the owner saw |

**One signature.** The service sends the checked fields, never typed data or a text to sign, in `request_approval`.
A payment requires a nonempty `orderId` of at most 100 characters, matching the limit in the HTTP MCP.
The host shows the operation details, verifies the owner and keeps the request. The service then checks the order,
the policy and the time again, rebuilds the request and repeats it in `open_cdp`. The host compares every field,
uses the approval up, builds the signing call itself and lets through just that one call. The signature comes back in
`cdp_exchange` to the service, which verifies it and sends it to the market. It never enters the channel of the agent,
the window, a log or the journal. A `read_account` connection cannot sign.
Replacing or erasing the active credentials voids their approvals. The host
checks the installation, profile and active generation again when opening a signing connection.

Names and forms of credentials are searched in every message of the CLI. This is a second net and does not know every
secret. What keeps them out is that the host never puts one into a message.

`wallet/tests/vectors/host-v1.json` has the messages for both languages.

## 5. States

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

## 6. Interfaces of the service

In `src/contracts/service/`. Expected refusals are values, never exceptions.

| Interface | Built in | Stand-in in `tests/support/` | Tested in |
| --- | --- | --- | --- |
| `MarketClient` | W03 | an in-memory market of W03 | W03 |
| `MarketService` | W14, W15 | `fakeMarketService` | W14, W15 |
| `WalletService` | W04, W14, W15 | `fakeWalletService` | `tests/ipc/channel.test.ts` |
| `NativeHost` | W04–W08, W12 | `fakeNativeHost` | `tests/contracts/public.test.ts`, `tests/ipc/host.test.ts` |
| `WalletProvider` | W09 | `fakeWalletProvider` | W09 |
| `PolicyVerifier` | W10 | `fakePolicyVerifier` | W10 |
| `ChainReader` | W11 | `fakeChainReader` | W11 |
| `OrderValidator` | W11 | `fakeOrderValidator`, which checks only `maxPrice` | W11 |
| `OperationStore` | W13 | `fakeOperationStore` | `tests/contracts/deadlines.test.ts` |

`NativeHost` covers three interfaces of W01. `SecretStore` exists only in Rust, and TypeScript sees its state. `PlatformGuard`
is `readiness` and the proven `client` of a connection. `ApprovalService` is `requestApproval` and `withdrawApprovals`: there
is no approval object in TypeScript, because only the host can use one up.

`CheckedOrder` and `CheckedOpening` can be made only by their own checks in typed code. The journal alone decides what became
of a payment. Only `settle`, which gets facts from the chain, reaches `verified`, `not_charged` and `conflict`.
Reservations identify the buyer, chain, market and entry. Hexadecimal addresses and nonces compare without regard to
letter case. A live nonce cannot be reused by the same buyer. Before changing an operation, `settle` matches the buyer,
full entry reference, the block’s chain ID and nonce against that operation. A mismatch returns `order_mismatch` and keeps
the reservation, even when a safe block shows an unused nonce after expiry.

## 7. Boundaries

`wallet/tooling/boundaries.ts` lists what the agent, the page and the service may be made of: folders, packages and Node
modules. It is a list of what is allowed, so a new privileged folder is out of reach from the start. A test follows all
imports, also re-exports, types and dynamic ones, and the builds of the agent and the service fail when the finished file
contains a module from elsewhere. Fixtures that break the rules prove that both checks work. The page of the window uses the
same plugin in its own build. The service cannot import child processes or code of the agent server.

Packages are allowed by exact entry point, because `@modelcontextprotocol/client/stdio` starts processes. The build also fails
when a bundled package brings a Node module that the program may not use. Beyond that the code of allowed packages is not
inspected, and the check is no protection against a changed program on the computer: that is W02 and W18.

## 8. Targets

Proposed, none is supported yet. W02 and W18 may change them, and W19 decides about support.

| | Proposed | Checked today |
| --- | --- | --- |
| macOS | 14 or later, Apple silicon and Intel, signed and notarized `.dmg` | no |
| Windows | 11, x64, signed installer | no |
| Linux | Ubuntu 24.04, x64, a desktop session with Secret Service, `.deb` | TypeScript part only |
| Clients | Codex and Claude Code. W02 records their versions | no |

A release needs an Apple Developer ID and a Windows signing certificate. The project has neither yet.
