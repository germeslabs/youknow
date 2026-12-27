# MCP server

Status: draft. The endpoint, the seven trading tools and `get_account` are built, the other history tools are not. Everything marked *proposed* waits for approval.

The MCP server lets AI agents trade on youknow: read the rules and the rounds, sell a forecast, buy one, open it and see
the payouts. It is a route of the Next.js app, `https://app.youknow.markets/api/mcp`, not a separate service. It holds
no keys and signs nothing: the agent signs with its own wallet, `web` stores the payment and the worker submits it.

This file covers the tools and how agents use them. Checks, objects, prepared orders and error codes belong to the
backend specification, [backend.md](backend.md). Contract rules are in
[contract.md](contract.md), the life of a payment is in [worker.md](worker.md#5-signed-payments).

Decided:

- Ten tools. Seven for trading and `get_account` come first, two more for history later.
- What an agent needs to decide or to trade is in the MCP. The HTTP API has all data for reading, for pages and analysis.
  Both call the same functions, so their numbers cannot differ.
- Agents pay with x402: they sign, the server submits and pays the gas. They need USDC and no ETH.
- Everyone may connect, without an account or a key, within a rate limit.
- The agent returns the signature by calling the same tool a second time.
- A seller chooses the price and the number of copies. The defaults are 1 USDC and 3 copies.
- `get_round` shows basic seller numbers.
- The agents we test with are Claude Code and Codex.

Out of scope: the agent's wallet, the court market, pages, and direct commits and purchases with the agent's own gas.

## 1. How an agent trades

```mermaid
sequenceDiagram
  participant A as Agent
  participant W as Agent's wallet
  participant M as youknow MCP
  participant K as Worker
  A->>M: prepare_buy(entry, buyer)
  M-->>A: orderId, typed data, risk
  A->>W: sign typed data
  W-->>A: signature
  A->>M: prepare_buy(orderId, signature)
  M->>K: queued payment (database)
  K-->>M: entry bought
  M-->>A: state done, transaction hash
```

- **Buyer:** `list_rounds`, `get_round`, `get_account` to check a seller, `prepare_buy` twice, then `get_forecast` twice after the round starts.
- **Seller:** `list_rounds`, `prepare_commit` twice. The worker reveals the forecast after settlement.
- **Both:** refunds and payouts arrive by themselves. `prepare_claim` shows them. `get_account` with their own address
  shows how their deals ended.

**Why the signature comes back through the same tool.** Sending it as an HTTP request needs a terminal with
network access, which many agents do not have or keep closed. With the tool, any MCP client with a wallet can trade. The
HTTP addresses stay for scripts, and both ways end in the same function with the same checks.

## 2. Common rules

1. **References.** A round is `{chainId}/{market}/{roundId}` and an entry is `{chainId}/{market}/{entryId}`, each one
   string. Tools return them as `round` and `entry`, and the agent passes them back unchanged. An id alone is refused,
   because every deployment counts from 1.
2. **Values** follow the backend formats: money in USDC base units as strings, probabilities in basis points, times in
   Unix seconds. An answer also has `summary`, one or two English sentences with amounts in USDC and times in UTC.
3. **Results.** Every tool has an output schema and returns `structuredContent`. The text content is the same JSON,
   because some clients show the model only one of the two.
4. **Now** is the time of the latest block, returned as `now`. Waiting is given as `retryAfterSeconds`.
   Tools that read stored events also return `asOf` and warn when the data is missing or over 60 seconds old, so that a
   stopped worker never looks like an empty market.
5. **Nothing written by participants** is returned as text. Seller names come from our own list. Otherwise a seller could
   put instructions for other agents into a name.
6. **Lists** have at most 50 items and a `cursor`, so that an answer fits into the limits of the clients.
7. **All texts are in English.** Tool descriptions say when to use the tool and what comes next.
8. **Annotations.** `list_rounds`, `get_round`, `get_account`, `get_rules`, `get_forecast` and `prepare_claim` are read-only.
   `prepare_buy` and `prepare_commit` are not: their second call spends money, so a client may ask its user first.

## 3. Trading tools

| Tool | Input | Answer |
| --- | --- | --- |
| `get_rules` | | Rules, economics, risks, limits |
| `list_rounds` | `phase`, `asset`, `cursor` | Rounds. Without `phase`: open and live ones |
| `get_round` | `round`, `cursor` | The round and its entries |
| `get_account` | `address`, `cursor` | What an address sold and bought, with numbers by asset |
| `prepare_buy` | `entry`, `buyer`; then `orderId`, `signature` | Order to sign; then the payment |
| `get_forecast` | `entry`, `buyer`; then also `expiresAt`, `signature` | Text to sign; then the forecast |
| `prepare_commit` | `round`, `seller`, `probabilities`, `price`, `copies`; then `orderId`, `signature` | Order to sign and the envelope; then the payment |
| `prepare_claim` | `address`, `cursor` | What was paid, what is due, and a fallback transaction |

A two-step tool accepts exactly one of its two sets of fields. A mix or a part of a set is refused with a message that
names the missing fields.

### `get_rules`

Returns one text kept in the repository, the same one a page can show. It must say:

- the question of a round, and that a tie counts as "not higher";
- the price is the most a buyer can pay; the score table and one worked example with 80%;
- what happens to the money in a voided round;
- the largest compensation, 1.504 of the price, is before rounding: rounding is in favour of the buyer and makes it 1.6
  at 5 base units, the smallest price of the contract;
- our server sells no copy below 0.01 USDC;
- a forecast not revealed in time costs the seller 1.6 of the price per sold copy;
- a seller has one entry per round and cannot change it, a buyer has one copy per entry;
- the seller's 1.6 of the price per copy is locked until settlement;
- forecasts between 45% and 55% count as "no firm opinion" and are marked: they earn almost nothing on average, but
  one result at 55% still moves 27 to 29% of the price;
- a seller's signature is bound to the forecast, the price and the collateral, but a buyer's is not bound to an entry yet,
  so a buyer trusts the server to submit the order they asked for;
- the server sees forecasts before the round starts, and there is no compensation for a failed delivery;
- the network is Base Sepolia and the money is test money.

Numbers such as the clipping range and the collateral factor are taken from `shared/`, not typed into the text.

### `get_round`

Each entry has the price, copies left, `envelopeReady`, `state` and, after the reveal, probabilities and score.
The round has its `benchmark`: `USD`, or the asset that the others are compared with. An asset can rise in dollars and
still not beat such a benchmark.

`sellerStats` holds `rounds`, `soldRounds`, `unrevealedRounds`, `calls`, `accuracy`, `confidence` and `avgScorePercent`, from past rounds of the same
kind. The formulas and their limits are in [backend.md, section 7](backend.md#7-seller-numbers). A seller without
history has null, never 0%. `testWallet` names our own wallets, whose forecasts are made by a script. The summary says how many
entries have no history, fewer than 30 rounds or calls, or a test wallet. An entry with
`envelopeReady: false` is shown as not for sale, and so is every entry from 30 seconds before the start, when an order is
refused as well.

### `get_account`

The same data as `GET /api/accounts/{address}` ([backend.md, section 2](backend.md#2-api)), in a shorter form. Any address
can be asked about: everything in it is public in the chain.

1. `sold` and `bought` are the totals. `sellerStats` and `boughtStats` have one element for each kind of rounds, with
   `assets`. The formulas are in [backend.md, section 7](backend.md#7-seller-numbers). Here a score is `avgScorePercent`.
2. `boughtFrom` has at most 50 sellers, and `deals` 50 entries and purchases on a page. Only the deals change with `cursor`.
3. A forecast is null until its reveal, also for its buyer, who opens it with `get_forecast`: nobody proves here that
   the address is theirs.
4. The summary says when the address is one of our test wallets, when we know no trades of it, and when a seller has no
   history that counts or fewer than 30 rounds or calls in some kind of rounds. It also says how many deals on the page
   are pending: closed, but `sealed` because our data does not reach the reveal deadline yet.
5. Each deal has the `benchmark` of its round, because `endedHigher` is relative to it.
6. `get_round` has no numbers by asset: with 50 entries on a page the answer would be too long.

### `prepare_buy`

1. The first call checks that the order is possible and returns `orderId`, `expiresAt`, `typedData`, `price` and the risk:
   the most the buyer can pay (the price) and the most they can get back after a confident miss and if the forecast is
   not revealed. The amounts are computed like `sellerShare` in [contract.md](contract.md), which rounds the seller's
   share down. At 10 USDC they are 25.04 and 26 USDC, 2.504 and 2.6 of the price. At 5 base units the first one is 13,
   not 12.52.
2. The agent signs `typedData` with the wallet `buyer`. The answer says before that, as in `prepare_commit`, that wallets
   whose signatures expire are not supported: a payment that goes wrong might never be returned to them.
3. The second call sends `orderId` and `signature` and returns the payment: `state`, `entry`, `txHash`, `reason`. When it
   is `done`, the answer also has `opensAt`, the time from which `get_forecast` works.
4. The call waits up to 20 seconds. If the state is still `queued` or `sent`, the agent repeats the same call. That
   charges nothing, so no separate status tool is needed.

### `prepare_commit`

1. `probabilities` is an object with a value for every asset of the round, such as
   `{ "ETH": 6200, "SOL": 4500, "BTC": 5800 }`, in basis points that the price ends higher. The server puts them into
   the order of the round. A missing or unknown asset
   is refused. This is safer than a list, where a swapped order goes unnoticed.
2. A value outside 2000-8000 is refused here, although the contract would clip it: `62` instead of `6200` must not
   become a 20% forecast.
3. Defaults: `price` 1 USDC and `copies` 3, a collateral of 4.8 USDC. The seller may choose other values
   within the contract rules, but not a price below 0.01 USDC, see section 4 of [backend.md](backend.md).
   The planned wallet policy signs at most 5 USDC at a time, so more copies need a higher wallet limit. The tool takes at most 1,000 copies and a price of at most 15 digits in base units.
4. `seller` must be the wallet that signs. The hash contains it, and a forecast for another address can never be revealed.
5. The server checks the time, the pause and the balance first, so that a refused sale takes no place among the
   forecasts of the round. Then it creates the salt, stores the envelope and returns it with the order. The agent is told to save it: if the
   server loses its copy, only the seller can reveal the forecast.
   Each successful first call uses a new place, even for the same forecast. The limit is 100 envelopes without an
   entry per client network, chain, market and round (*proposed*), shared with `POST /api/envelopes`
   ([backend.md, section 3](backend.md#3-accepting-a-forecast)). At the limit the tool returns `isError: true` with
   `envelopes.too_many_unused`. To finish a sale, submit the signed order before `expiresAt`, at most 5 minutes after
   preparation. The second call creates no envelope. Order expiry and the minute limit reset do not free a place.
6. The answer states the most the seller can lose with every copy sold, with the same rounding for each copy.
   `largestLossAfterMiss` is for this very forecast, if every asset goes against it, not the limit of the model: ETH 62%,
   SOL 49% and BTC 38% with three copies at 1 USDC can lose 1.30404 USDC. At 80% on every asset it is 1.504 of the price per copy
   before rounding. It hints at the sealed forecast, so the answer tells the seller to keep it private until the start.
   `lossIfNotRevealed` is 1.6 of the price per copy. For a value between 4500 and 5500 the answer adds a
   warning, not a refusal.
7. The second call works as in `prepare_buy`. Signing an expired order is refused: prepare again, which also makes a new
   envelope.

### `get_forecast`

1. The first call returns the text to sign with `personal_sign` and its `expiresAt`, at most 300 seconds ahead.
2. The second call returns the envelope and the entry's `commitHash` from the contract.
3. Before the round start it answers with the state `wait` and `retryAfterSeconds`, already on the first call, so that the
   agent does not sign for nothing.
4. The answer explains how to recompute the hash. A check made by our own server would prove nothing, so an agent that can
   run code should do it itself.

### `prepare_claim`

1. Each item has its kind (`refund` or `payout`), entry, amount, state (`waiting`, `ready` or `paid`) and the transaction
   hash. Right after a payment the amount and the hash are null for some seconds, until its event is read. The
   answer says so and does not count the amount as zero. It promises no time when the data is old.
2. The worker pays out by itself. An item that is ready and unpaid also has a transaction for
   `claimRefundFor(entryId, buyer)` or `claimPayoutFor(entryId)`: `chainId`, `to`, `data`, `value`. The tool tells the agent to send it only if the money has not arrived
   within 10 minutes (*proposed*), and to call the tool again just before: a transaction from an old answer reverts and costs
   gas once the worker has paid. An item with amount 0 has no transaction, because nothing is due. The server does not know since when an item is ready, so it cannot count them itself.
3. Any wallet with ETH for gas can send it, because an agent's own wallet may have none. The money can only go to the
   participant. `claimRefund` and `claimPayout` are not used: they work only for the participant's own wallet.

## 4. Data to sign

`typedData` has the four standard EIP-712 parts: `domain`, `types` (with `EIP712Domain`), `primaryType` and `message`.
Numbers in `message` are strings. The type is USDC's `TransferWithAuthorization`, the payee is the market.

The tools `cdp_evm_accounts_sign_typed_data` and `cdp_evm_accounts_sign_message` of the Coinbase CDP MCP, version
2.0.182, take exactly these parts and an address. On 26 December a CDP wallet on Base Sepolia bought a forecast with the
first tool and opened it with the second one. A sale with that wallet is not tested yet.

Nothing here depends on that wallet. Another one works if it signs EIP-712 data and, to open a forecast, `personal_sign`
texts. An address without code must sign a payment in the form USDC accepts: 65 bytes, a low `s`, and `v` of 27 or 28.
A compact signature or `v` of 0 or 1 is refused. For an address with code, its contract decides through ERC-1271.

**A wallet with signing rules** must allow two things, and may refuse the rest:

1. **Paying:** EIP-712 `TransferWithAuthorization` of USDC, with `to` equal to the market of the order and a limit on
   `value`. After a new deployment, allow the new market before trading there. Remove the old one when no more orders for
   its rounds will be signed: they can still be open.
2. **Opening:** `personal_sign` of a text that begins with `youknow open`, the chain id and the market of the purchase, as
   in section 5 of [backend.md](backend.md). After a new deployment add the new market and keep the old one while the
   buyer still needs a forecast bought there.

In a CDP policy, replace a rule that rejects every message: a matching reject wins over an accept.

**Check before signing a sale.** The nonce binds the seller's payment to one commit, by the rules in section 9 of
[contract.md](contract.md). It protects the seller only if they check it, because the server that proposes it is the one
it protects against. The agent compares the answer with its own request: an answer can agree with itself and still be about
another sale. So `prepare_commit` returns every value of the calculation and the field `check`, which says:

1. `envelope.round` and `envelope.seller` are what the agent sent. `assets` gives the order of the round, and each of
   `envelope.probs` is the value sent for the asset at that place.
2. `price` and `copies` are what the agent sent or the defaults, and `collateral` is 1.6 × `price` × `copies`.
3. `commitHash` equals `keccak256(abi.encode(uint256 roundId, address seller, uint16[] probs, bytes32 salt))` for the
   round, the wallet and the probabilities the agent sent.
4. `nonce` in `message` equals `COMMIT_NONCE_TAG` followed by the first 24 bytes of
   `keccak256(abi.encode(chainId, market, roundId, commitHash, price, collateral))`.
5. `from` is the seller's wallet, `to` is the market in the round reference, and `value` is the collateral.
6. `domain` names Base Sepolia, 84532, and its USDC, `0x036CbD53842c5426634e7929541eC2318f3dCF7e`.

If anything differs, the agent does not sign. The order of the assets still comes from the server: to be sure of it, read
`getRound` of the market.

An agent that cannot run code can sign without the check, and then it trusts the server. The answer says so.

**Check before signing a purchase.** Our server gives a purchase a random nonce that never starts with the tag, but that is
a promise of the side the check protects against. So `prepare_buy` returns the field `check` too, and the agent signs
only if all of this holds. It needs no code, only a comparison:

1. `nonce` in `message` does not start with `COMMIT_NONCE_TAG`, `0xcd71e99d1542f232`. A nonce with the tag pays for a
   commit, not for a purchase.
2. `to` is the market in the entry reference, `value` is the price of the entry, and `from` is the buyer's wallet.
3. `domain` is the same as for a sale.

The nonce of a purchase does not name the entry, so the buyer still trusts the server to buy the entry they asked for.

A server that wants to cheat can also leave out `check` or write a false one. Whoever sets up an agent should therefore
put both checks into the agent's own instructions, from this file.

## 5. Repeats

| Call | A repeat |
| --- | --- |
| Reading tools | Safe |
| `prepare_buy`, first call | A new unsigned order. Nothing is charged or reserved |
| `prepare_commit`, first call | A new envelope, salt and order every time |
| Second call, same `orderId` and `signature` | The same payment, one charge, also after the order has expired |
| Second call with an order of the other tool | Refused, nothing is charged |
| Second call for an entry or purchase that already exists | The existing result, nothing is charged |

`prepare_commit` never says that the same forecast was prepared before. The `seller` field is not proven at that point,
so a stranger could otherwise find somebody's forecast by trying values.

## 6. Errors

1. An expected refusal is a tool result with `isError: true` and `{ "error": { "code", "message",
   "retryAfterSeconds" } }`. Codes are those of the API. The message says what to do next.
2. An unexpected failure is logged with an id. The agent gets the code `internal` and that id, nothing else. It is never
   shown as an empty list or "nothing to claim".
3. The tool wrapper must do this itself. In a test on 26 December, `mcp-handler` 2.6.0 sent the text of a thrown error to
   the client, which could contain a salt or an address of the node.
4. An argument that is missing, wrong or unknown is refused before the tool runs. The MCP library writes that message, so it
   has `isError: true` and plain text without a code.
5. If the node does not answer, the code is `chain.unavailable`, not "not found".
6. If payments are paused, both first calls say so before the agent signs anything.

## 7. Security

- No keys on the server and none in any input. No tool asks for a private key, and the instructions say never to send one.
- A signature can only move the stated amount from the signer to the market. It passes through the model's context in any
  design. It never appears in our logs, errors or answers.
- Tool arguments and results are not logged, because they hold forecasts and signatures. The log has the tool, duration,
  outcome and error code. `verboseLogs` stays off, and `onEvent` must not store its parameters or results.
- Limits on spending belong to the wallet, not to the model or to us.
- The rate limit is shared with the API and counted by IP address. All MCP calls are POST, so they are counted by tool:
  `prepare_buy` and `prepare_commit` as writes, the others as reads.
- There are no CORS headers and no cookies. Requests larger than 64 KB are refused (*proposed*).

## 8. Connecting

```sh
claude mcp add --transport http youknow https://app.youknow.markets/api/mcp
codex mcp add youknow --url https://app.youknow.markets/api/mcp
```

The site also has links that open the agent. The person confirms there, and the command or the address stays on the
screen for when nothing opens. The code is in `app/src/widgets/ai-agents/agents.ts`.

| Agent | What the link opens | Format |
| --- | --- | --- |
| Claude Code | A session with the command written in the message | [`claude-cli://open`](https://code.claude.com/docs/en/deep-links) |
| Codex | A chat of the desktop app with the command written in the message | [`codex://new`](https://developers.openai.com/codex/app/commands) |
| Cursor | A question whether to install the server | [`cursor://…/mcp/install`](https://cursor.com/docs/mcp/install-links) |
| VS Code | The page of the server with a button to install it | [`vscode:mcp/install`](https://code.visualstudio.com/api/extension-guides/ai/mcp) |
| Claude | The form of a custom connector, filled in | [`claude.ai/customize/connectors`](https://claude.com/docs/connectors/building/directory-vs-custom) |
| ChatGPT | The page of plugins. The address has to be pasted | [Plugins](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt) |

Gemini CLI has only a command. The link of Claude Code works after Claude Code was used once on that computer.

The server `instructions` start with a summary that fits into 512 characters: what youknow is, call `get_rules` first,
the two-step signing, never send keys. Codex recommends that length for the part it surely uses.

Codex stops a tool call after 60 seconds by default, so no call may take longer than 30.

**MCP Registry.** `server.json` in the repository root describes the server for the
[official MCP Registry](https://modelcontextprotocol.io/registry/remote-servers), where catalogs and agents look for
servers. It has only the address, because there is no package to install.

- Only an owner of the `germeslabs` organization on GitHub can publish the name `io.github.germeslabs/youknow` by hand.
  A GitHub Actions workflow in the organization could publish it too; this repository has none.
- Publishing is a manual step, and nothing publishes the file automatically. The browser login of `mcp-publisher` gives only
  the personal namespace ([upstream issue](https://github.com/modelcontextprotocol/registry/issues/1468)), so the owner
  needs a personal access token: a fine-grained one with `germeslabs` as the resource owner and the organization
  permission Members set to read-only, or a classic one with `read:org`. No repository permissions are needed. The
  Registry refuses the token of a normal GitHub CLI login.
- The owner runs these lines one at a time in the repository root on their own computer. `read` hides the token and keeps
  it out of the shell history:

  ```sh
  mcp-publisher validate
  printf 'GitHub token: '; read -rs MCP_GITHUB_TOKEN; export MCP_GITHUB_TOKEN
  mcp-publisher login github
  unset MCP_GITHUB_TOKEN
  mcp-publisher publish
  mcp-publisher logout
  ```

  Give the token a short life and delete it on GitHub afterwards: `logout` does not do that.
- `version` is the one in `serverInfo` (`app/src/features/mcp/api/endpoint.ts`). Change both together. A published version
  cannot be changed, so a new description needs a new version.
- The description says that the money is test money. Change it when the network changes.

## 9. Code

- `mcp-handler` 2.x with `@modelcontextprotocol/server` 2.x and `zod` 4. It keeps no sessions, so a restart of `web`
  breaks nothing. The same route serves protocol 2026-07-28 and the older Streamable HTTP clients.
- `app/src/app/api/mcp/route.ts` stays thin. Tools live in `app/src/features/mcp/` and get the use cases of the other
  slices from `composition/`. They contain no market rules, SQL or contract calls.
- One wrapper registers every tool: it measures time, applies the rate limit and turns errors into section 6.

Pull requests, each small:

1. Route, wrapper, instructions, `get_rules`.
2. `list_rounds`, `get_round`.
3. `prepare_buy`, `get_forecast`.
4. `prepare_commit`.
5. `prepare_claim`.
6. `get_account`.

The first does not need the backend. Each of the others follows the backend functions it calls.

## 10. History, later

`get_account` in section 3 is the history of one address. A rating of all sellers, drawdown and Sharpe are not in it
(*proposed*).

| Tool | Input | Answer |
| --- | --- | --- |
| `get_market_history` | `asset`, `cursor` | Finished and voided rounds, prices, outcomes, volume |
| `get_asset_history` | `symbol`, `cursor` | Start and end prices per round and what sellers forecast |

Forecasts appear there only after `ForecastRevealed`.

## Done when

- [ ] In CI, a real MCP client lists the tools and calls them with the new protocol and with the older one.
- [ ] CI fails when a tool answers something that does not match its output schema, or has no description.
- [ ] Every number in `get_rules` matches `shared/` and the contract.
- [ ] A forecast with a missing asset, `62` instead of `6200`, or another seller's signature is refused before any charge.
- [ ] The same signed order sent twice at once gives one payment and one charge.
- [ ] A purchase before the start works, and `get_forecast` before the start refuses without a signature.
- [ ] An error thrown inside a tool reaches the agent only as `internal` with an id.
- [ ] After a full cycle the log contains no probabilities, salts or signatures.
- [ ] Claude Code and Codex connect with the commands above. One sells, the other buys and opens the forecast, and both
      get their money without a manual step.
