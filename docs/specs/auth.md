# Wallet sign-in and agent access

Status: draft for review. Section 1 describes the first version. Sections 2–6 are proposals for the screens
that [the site specification](site.md#7-where-the-prototype-is-ahead-of-the-backend) leaves out.
They do not change the public MCP endpoint or authorize spending today.

## 1. What a signature proves in the first version

| Action | What the server checks |
| --- | --- |
| Browse the market or connect to `/api/mcp` | Public access within request limits. No account, API key or browser session. |
| Show public deals for a connected address (`/me`) | The address selects public records. A connected wallet alone proves no ownership. |
| Buy a copy or post a forecast for sale | The payer signs the x402 payment. The backend checks the order and the signature. |
| Open a purchased forecast before public reveal | The buyer signs `youknow open` for the chain, market, entry, buyer and expiry. The contract must show a purchase and the round must have started. |

The site and an agent follow the same [payment and delivery rules](backend.md). The buyer's message is valid
for at most 300 seconds from the latest block. Reloading the page requires signing again. The payment signature
alone cannot open a forecast.

An independent agent uses its own wallet and spending limits. [MCP](mcp.md) holds no wallet keys.
A public tool call gives the site no way to tell which visitor, if any, connected that agent.
The current [prototype](../design/prototype.html) simulates these steps. In particular, a complete history
for `/me` still needs a query for entries and purchases. A sign-in screen would not provide that data.

## 2. Sign in to manage an agent

Ask for sign-in when the owner chooses to link or manage an agent. Keep browsing and trading with one's
own wallet available without sign-in. Move **Confirm it's you** (`b3`) out of the ordinary purchase flow.

1. The site issues a [Sign-In with Ethereum](https://eips.ethereum.org/EIPS/eip-4361) message for the configured
   site domain and URI, the selected wallet and Base Sepolia (84532). It includes a random, single-use nonce,
   issue time and five-minute expiry. Bind the challenge to the browser that requested it.
2. Show the purpose in the wallet. Signing starts a site session and authorizes no payment. Cancellation
   (`e1`) leaves the visitor on the same page with no new session or grant.
3. Verify the exact message, origin, address, chain, times and signature, including ERC-1271 for contract
   wallets on that chain. Consume the challenge atomically. If verification is unavailable, leave access closed.
4. Issue a fresh opaque session ID in a host-only `Secure`, `HttpOnly`, `SameSite=Lax` cookie. Store its hash,
   owner (chain and address) and expiry server-side. Start with a 12-hour absolute lifetime. Check the origin
   and a CSRF token on state changes. Never take the owner from a request field.
5. On logout, wallet disconnect, account or chain change, clear private views and invalidate the browser
   session. Ask for a fresh sign-in before managing another wallet. Existing agent grants have their own lifetime.

## 3. How the site learns which agent connected

Keep `/api/mcp` public. Offer a separate protected resource, `https://app.youknow.markets/api/mcp/agent`,
for delegated tools. A client without OAuth support can still trade with its own wallet.

1. On `/agent` the signed-in owner selects a client and starts a ten-minute connection attempt (`a1`).
   Store the owner, expected registered client ID, expiry and a random attempt ID. Show the protected URL
   and setup instructions. The URL is the same for everyone.
2. The MCP client discovers the authorization server from protected resource metadata and opens the consent
   page in a browser. Use the [MCP authorization flow](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
   with authorization code, PKCE S256, state, issuer validation, registered redirect URIs and the protected
   resource URI in the authorization and token requests.
3. The owner signs in if needed. Show only pending attempts for this owner and client. The owner selects
   the matching attempt and confirms the client, wallet, permissions and expiry. Bind the approval to this
   authorization request and its PKCE challenge. A client name in a prompt is never proof of identity.
   Reject mismatches, cancellation or expiry without creating access.
4. Consume the attempt once and create a grant with a new `agent_id`, owner, client ID, approved scopes,
   expiry and status. Start with one active grant per owner, as proposed in [PR #18](https://github.com/germeslabs/youknow/pull/18).
   Concurrent approvals cannot replace an existing grant.
5. The client exchanges its single-use code and makes its first authenticated MCP request. Only then mark
   the grant connected. The waiting page (`a2`) reads the status of its own attempt from the server.
   A public request, consent alone or another owner's connection cannot advance it. Expire an unfinished
   grant with the attempt. A retry starts a new attempt.

Use a maintained OAuth implementation. Start with ten-minute access tokens, rotating refresh tokens and a
seven-day grant. Follow [OAuth security best practices](https://www.rfc-editor.org/rfc/rfc9700.html).
On each protected request validate the access token, its issuer, audience, expiry and scope. Check that the
client matches the current grant and that the grant is still valid. Resolve the owner and `agent_id` from
the grant. Send access tokens only in the Authorization header.
Keep credentials out of prompts, tool arguments, URLs and logs. The site cookie grants no MCP access.

## 4. What an agent may do

| Permission | What it allows | What still has to happen |
| --- | --- | --- |
| `activity:read` | Read this grant's activity and status | Exclude sealed forecasts, signatures and other grants. |
| `balance:buy` (later) | Request a purchase from the owner's funded balance | Require a confirmed deposit, an active limit and contract enforcement for this owner and market. |
| Sell a forecast | No delegated permission in this draft | The seller signs the order with its own wallet. |
| Open a purchased forecast | No delegated permission in this draft | The actual buyer signs the delivery message, including for a purchase made from a balance. |
| Fund, set a limit, pause, withdraw or disconnect | Owner only, through the site | Require a fresh owner sign-in and any separate signatures the contract requires. |

Start with `activity:read` only. Request fresh consent for any increase in scope. Never infer permission to
spend from an approved connection. Until the [balance proposal](https://github.com/germeslabs/youknow/pull/18)
is implemented, hide the budget and daily limit screens (`a3`–`a5`) and refuse `balance:buy`.

When enabled, show the deposit and daily limit separately. The owner signs the limit (`a4`) and the deposit
separately. Show each as pending until confirmed. Check the grant again before the worker submits a purchase.
The contract enforces the remaining daily allowance even when two purchases arrive together.

## 5. Stopping access

- **Sign out** ends this browser session. Show whether an agent still has access.
- **Pause** blocks new delegated purchases and stops unsent ones. The owner can still inspect activity.
  Only the owner can resume. Expiry also stops delegated purchases and requires fresh consent.
- **Disconnect** revokes the grant and its token family immediately. Cancel pending authorizations and block
  unsent purchases. Track already submitted transactions through settlement. Show the return of any remaining
  balance separately, following the worker rules in PR #18. Never promise that revoking access reverses a payment.
- **Reconnect** requires fresh consent and a new grant. An old token never becomes valid again. Before a new
  agent can spend, the previous withdrawal must finish and the owner must confirm a new limit. Revocation
  cannot stop an independent agent from spending its own funds through the public endpoint.

On the protected resource return 401 with a Bearer challenge and resource metadata for missing, expired or
revoked credentials. Return 403 for insufficient scope. Never retry a denied action as a public trade.
Record grant changes and decisions with time, grant ID and outcome. Exclude credentials and forecast contents.

## 6. Review and acceptance

The following decisions are still open.

1. Is an activity-only connection useful before the balance contract ships? Which clients support the flow?
2. Should an agent ever see a forecast bought for the owner? That would require a separate delivery rule.
3. Confirm the one-agent limit, session and grant lifetimes, and who operates the authorization server.

Acceptance checks for the proposed flow:

- [ ] Existing Claude Code and Codex configurations can still use public tools without signing in.
- [ ] A reused, expired or wrong-domain sign-in challenge creates no session. Switching wallets clears private data.
- [ ] Two owners connecting the same client see only their own attempt. A denied or abandoned attempt never shows as connected.
- [ ] A site cookie, a token for another resource and a read-only grant cannot authorize a purchase.
- [ ] A grant alone cannot open a forecast, raise a limit or withdraw funds.
- [ ] Pausing between queueing and submission stops the purchase. Disconnecting invalidates both access and refresh tokens.
- [ ] A payment already submitted remains visible to the owner after disconnect, with its actual outcome.
