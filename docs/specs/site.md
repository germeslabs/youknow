# Site

Status: draft for review. The screens were chosen by Konstantin. Items marked *proposed* wait for approval.

The site lets a person buy a forecast, sell their own, or connect an agent that does both. This file says what each page
does, where its data comes from and in which order to build it. How it looks is in the prototype:

- [`docs/design/prototype.html`](../design/prototype.html): every screen, clickable, phone and computer. The strip at the
  top moves time. `prototype.html?s=<step>` opens one step, the step ids are in brackets below.
- [`docs/design/journey.html`](../design/journey.html): the map of all steps, with the reason for each one.

The start page `/` is a React page, described in section 2. The other pages are not ready, so the site serves the
prototype at `/prototype.html`. Choose **Journey map**
in the prototype controls to open `/journey.html`. The map links back to individual steps, for example
`/prototype.html?s=b1`. All data is invented. Wallets, payments and agent actions are simulated.

The React page at `/ui-kit/` shows all shared UI components together, grouped by purpose. Each group also has its own
page, for example `/ui-kit/buttons` and `/ui-kit/typography`. Feature components stay out of the catalog. The examples
use invented data and send nothing. Their market and forecast links open the prototype. Only the copy actions write
to the clipboard.

The separate demo at `/ui-kit/landing` shows the start page widgets. Switch the note between blank, sealed, opened,
never opened and cancelled. Only the opened example shows the forecast and the two coupons. The confidence slider
uses the same amounts and paper colours as the start page. Both agent dialogs share the selector and command.
Only the guided demo adds a wallet checklist and a task preview. It never connects a wallet or sends a task.

For offline review, download both files into one folder and open them in a browser.

The code follows [`app/AGENTS.md`](../../app/AGENTS.md): pages read through the use cases of [backend.md](backend.md), and
submitting an envelope, a payment or an open request is a Server Action over the same use cases. The API routes named
below show which use case is meant. Only the state of a payment is polled from the browser. Money rules come from
[contract.md](contract.md). Where the prototype and those files differ, those files win; the known
differences are in section 7.

## 1. Build order

*Proposed.* Each step works on its own, so the demo can stop after any of them.

| Step | What | Why |
| --- | --- | --- |
| 1 | Colours, fonts, header, the note component, market, forecast page without buying | People can look around |
| 2 | Connect a wallet, buy, open, counting, all endings | The main story: a wrong forecast pays the buyer |
| 3 | Make a forecast, its page, its endings | A person can sell |
| 4 | My deals, agent page with the address and two messages | Coming back, and agents |
| 5 | Landing, finished rounds, seller page, search and filters | Uses the trades of a round, the history of an address and the numbers of the market from the API |

## 2. Pages

`{entry}` is `{chainId}/{market}/{entryId}`, as in the API. The addresses are *proposed*; the prototype has
shorter ones of its own, such as `/app` and `/connect`.

| Address | Page | Steps in the prototype |
| --- | --- | --- |
| `/` | Landing. In React, see below | `g1` |
| `/market` | Forecasts on sale, running and finished; search and filters | `g2`, `g3`, `g6`, `m1`; later `g7` |
| `/f/{entry}` | One forecast, from sale to result. After the result it is open to everybody | `b1`, `e3`, `b5`, `b9`, `b6`, `b10`, `r1` to `r6`, `g8` |
| `/make` | Make a forecast for the next round, in three steps | `s1`, `s9`, `s10`, `s8`, `s2`, `s3`; later `s11` |
| `/f/{entry}` for its seller | The seller's own forecast, from sale to result | `s4`, `s5`, `s6`, `s7` |
| `/me` | My deals: the wallets, the total, active deals, then history. The same for the wallet of an agent | `x6`, `x8`, `x9` |
| `/agent` | Connect an agent and add the address of its wallet | `a1`, `a2`, `a6`, `a7` |
| `/seller/{address}` | All results of a seller. A list of sellers comes with `sellerStats` | `g5` |

**The landing.** Its only action is a button "Connect your agent". It opens a window with the agents to choose from and the
text that connects each of them: a command, a setting or the address of [the MCP server](mcp.md). The window has no other
steps and asks for nothing. The header repeats the button only while no other one is on the screen. The page shows one
invented forecast, and its amounts are counted with the function that scores like the contract. A slider sets how sure its
seller is, from 51 to 80%, and shows what the seller earns when all three calls are right and pays when all three are wrong.
It links to no page that does not exist yet.

**Search engines and AI assistants.** Every fact of the landing is text in the HTML, the drawings only repeat it.
`/robots.txt` lets every crawler read the pages, but not `/api/`. `/sitemap.xml` lists the pages to show, now only `/`. The
prototype and the UI kit send `noindex`. `/llms.txt` has the same facts for agents: when an MCP tool or a money rule
changes, change it too.

Everything except your own deals works without a wallet. A wallet is asked for at the moment of buying or selling, and
afterwards the person is back where they were. Without a wallet `/me` offers the wallets at once and shows what will be
there (`x8`).

**My deals.** The first row is wallets: yours and those of the agents you added, each with its balance. Choosing one changes
everything below: what it made, paid, got back and has in active deals; active deals with a timer; history with a filter.
"Log out" stands next to the title. Agents stay in the list after logging out, because the list belongs to the browser.

**A finished forecast of somebody else** (`g8`) says first that the round is over, what the question was and who was right.
Then come the open note, the money of one copy, what happened at each hour, and other forecasts of this seller.

## 3. Buying

One window with three steps. The person always sees which step they are at.

| Step | Screen | What happens |
| --- | --- | --- |
| Look | `b1` | The note is sealed: the page never hints at the forecast. A table says what comes back if the seller was 60, 70 or 80% sure and right about every coin, some or none. Below it: how often the seller is right about each coin, what came back in each past hour and what the seller said then |
| Wallet | `b2`, `x4` | Choose a wallet. Without one: three steps to get MetaMask. Wrong network: ask to switch to Base Sepolia |
| No money | `x7` | Too little USDC: copy the address, open Circle's faucet, come back |
| 1. Check | `b7` | Price now, range of what can come back, "You can't cancel it" |
| 2. Sign | `b4` | The wallet signs the payment of the purchase route. No network fee |
| 3. Wait | `b8` | `queued` and `sent`. After 202 ask `GET /api/payments/{paymentId}` until `done` or `failed`. The window can be closed, the page still finds the purchase |
| Bought | `b5` | Time until the round starts, a reminder for the calendar |

What comes back per copy at price P: at least 0.144 P, at most 2.504 P after a confident miss before rounding, 2.6 P if the forecast is
never opened. The check screen shows 0.144 P to 2.6 P. Amounts are computed with the shared function that rounds like the
contract, never typed into a text.

| Answer | Screen | Text says |
| --- | --- | --- |
| The person closes the wallet | Back to the page | Nothing was charged |
| 503 `payments.paused` | `e6` | We did not take the money, try again in a few minutes |
| 409 `payments.sold_out` | `e5`, `e3` | Nothing was charged, and another seller for the same hour. If none is left, the way back to the market |
| 409 `payments.too_late` | Page | Sales are closed, with a link to the next round |
| 409 `payments.no_forecast`, or `envelopeReady` is false | Page | Not for sale, and another seller. The market does not offer such an entry |
| The same copy is bought again | `b8` or `b5` | The backend returns the payment that exists, nothing is charged twice |
| 402 after a signature, `failed` | `e2` | Nothing was charged, try again |
| 503 `chain.unavailable`, `chain.behind` | Page | We can't check it now. Never "not found" |
| 429 `requests.too_many` | Page | Too many requests, try again after `Retry-After` |

The codes `payments.sold_out`, `payments.too_late` and `payments.no_forecast` are taken from the open pull requests of the
backend. Its specification names only the reasons.

"Nothing was charged" is shown only when the payment was refused or is `failed`. While it is `queued` or `sent`, the page
says that it is still on its way. The site subtracts the payments it knows in this browser from the balance it shows and
checks, and offers no second purchase of the same forecast. The backend checks only the balance on chain, so of two
payments above it one ends as `failed`.

**Opening.** From the start of the round the buyer signs the text of `POST /api/entries/{entry}/open` (`b9`). The answer
is kept only in the memory of the page: not in the address, in storage or in a log. After a reload the person signs again.
Then the page shows the answer for every coin of the round, also a skipped one, and what would come back if the round
ended now (`b6`).

| Refusal of `open` | The page says |
| --- | --- |
| 401 | The signature is too old or from another wallet, sign again |
| 403 | This wallet did not buy the forecast |
| 409 | The round has not started yet. Offer the button again by itself |
| 404 for a bought entry | We could not deliver the forecast, and it is our fault. The result of the round still counts |

## 4. How a deal ends

Every ending has its own badge, picture and headline, and the headline is the money. The colour below is the colour of the
badge, not of the page. It is never the only sign: the badge always has words.

| Ending | Condition | Colour | Headline | Note |
| --- | --- | --- | --- | --- |
| Seller wrong (`r2`) | `revealed`, no call right | Dark green | You made 7.52 USDC | Torn, the stub is the seller's money |
| Some right (`r6`) | `revealed`, some calls right | Mint | You made 0.21 USDC, or You paid | Whole |
| Seller right (`r1`) | `revealed`, all calls right | Lilac | You paid 2.94 USDC for a good forecast | Whole |
| Never opened (`r3`) | `unrevealed` | Coral | You made 8.00 USDC | Dark, torn, "Never opened" under each coin |
| Cancelled (`r5`) | `voided` | Grey | You got all 5.00 USDC back | Stamp "Cancelled" |
| Counting (`b10`) | Round over, no result yet | Sand | Counting your result | Four steps instead of a note |
| No price (`r4`) | `awaiting` for more than 10 minutes | Sand | Your 5.00 USDC is safe | Says until when we wait (`voidAfter`) |

1. A call of exactly 50% has no side and does not count as right or wrong: the ending follows from the other calls. If no
   call has a side, use the mint colour with the words "The seller had no opinion". The badge counts the same way: ETH
   right, SOL and BTC skipped is "1 of 1 right".
2. A settled round whose forecast is not revealed yet stays at "Counting". After about 10 minutes the text says that we
   wait for the seller until `revealDeadline`. "Never opened" appears only from that time.
3. "Is in your wallet" needs `claimed`. Before that it is "on its way to your wallet". `amount` and `txHash` of a paid
   claim can be null for a few seconds: show the computed amount and no link.
4. After a wrong or hidden forecast the main button leads to other sellers, after a good one to the next forecast of the
   same seller.
5. Somebody who did not buy sees the same page about one copy. Its headline is about the seller, not about money: "Meridian
   was right about every call" (`g8`).

## 5. Selling

**By hand.** `/make` has three steps, one question on each. The main button is always visible: on a phone it stays above
the menu.

| Step | Screen | What the seller does |
| --- | --- | --- |
| 1. Answer | `s1`, `s9` | A large empty note, and for each coin a card with two buttons, "Will rise" and "Won't rise". After a tap the answer is printed on the note, the paper takes the colour of the level and a slider asks how sure, from 56 to 80%. Below: how the prices moved in the last hours. One coin is enough, "Skip ETH" removes an answer |
| 2. Price | `s10`, `s8` | Two numbers with minus and plus, or typed: the price of one copy, 1 to 100 USDC, and how many copies, 1 to 20. The note above has a tear-off stub for each copy. The deposit stands next to the button. If the wallet has less, the button is off and the page says what to do |
| 3. Check | `s2`, `s3` | The answer, the price, the gain if the calls are right and the loss if they are wrong, with all copies sold. "Change" leads back to a step and keeps the rest. The button says how much is put in and opens the signature. Next to it stands the most a wrong forecast loses; a forecast that is never opened loses the whole deposit of every sold copy |

People reach it from the menu ("Sell a forecast", on a phone "Sell"), from a line on top of the market and from the
landing.

1. "Won't rise" with 58% is sent as 4200: `probs` are always the chance that the price ends higher. A tie counts as "not
   higher".
2. The deposit is 1.6 of the price for each copy. Defaults are 1 USDC and 3 copies, as in MCP: a deposit of 4.80.
3. A skipped coin is sent as 5000. It scores zero, and the score is still the mean over all coins of the round: one answer
   counts for a third with three coins, and for a half in the older rounds of ETH and SOL. The check says so.
   Buyers learn about it only when they open the forecast, because nothing about the answer can be shown before. The slider starts at 56% because 45 to 55% counts as no firm opinion. MCP only warns about it.
   The limits of the form, whole USDC from 1 to 100 and up to 20 copies, are *proposed*: the contract has none of them.
4. The browser makes the salt from 32 random bytes and offers the envelope as a file to keep: if the server loses its
   copy, only the seller can reveal the forecast. Order: `POST /api/envelopes`, then the signed payment of the entry route.
   The browser computes the hash itself and takes the nonce of the payment from `commitNonceOf`, see section 9 of
   [contract.md](contract.md). A random nonce, which a standard x402 client makes, is refused. A purchase does take a
   random nonce. Where [backend.md](backend.md) says that the client chooses the nonce, that is true for purchases only.
5. The steps are the same as in buying: check, sign, wait. The check says that the forecast can't be changed or
   cancelled. What was signed is what goes on sale: while it is `queued` or `sent`, `/make` shows that forecast and offers
   no second one, also after the window is closed. This needs the `paymentId` in this browser; elsewhere item 9 applies.
   Disconnecting the wallet does not stop it: the same wallet finds it again. A wallet sells one forecast a round.
6. Forecasts close 60 seconds before the start. A wallet that already has an entry in this round goes to its page. Check
   it again after the wallet is connected on the last step and before asking for a signature.
7. While the round is on sale the seller sees copies sold, not who bought.
8. The server never returns an envelope to a seller. The browser keeps it in local storage under its `commitHash`, and the
   page of the forecast shows the answers from there (`s4`). In another browser it says that the answers are in the
   saved file and appear here once the forecast is revealed. A forecast that this wallet bought and opened is never stored,
   see section 3.
9. Errors are the same as in buying. Two more: `payments.already_committed` leads to the forecast that the wallet already
   has in this round, and `payments.order_in_progress` says that another forecast of this wallet is being sent. That answer
   carries no payment, so the page shows its state only if this browser kept the `paymentId`.

| Ending for the seller | Colour | Headline |
| --- | --- | --- |
| Earned (`s6`) | Dark green | You earned 2.70 USDC |
| Lost (`s7`) | Lilac | You lost 3.26 USDC |
| Never opened | Coral | You lost 1.6 of the price for each sold copy, with the reason |
| Cancelled | Grey | You got the deposit back |
| Nobody bought | Grey | You got the deposit back, with the badge "Nobody bought it" |
| Neither, less than a cent | Mint | You lost nothing and earned nothing |

Earned or lost depends on the money, not on the number of right calls: with some calls right it can be either. The badge
says "2 of 3 right", or "1 of 1 right" when the other coins were skipped. Counting and "No price" look the same as for a buyer.

**By an agent.** The agent uses its own wallet and the tools of the [MCP server](mcp.md), `prepare_commit` for selling and
`prepare_buy` for buying. The page `/agent` has three steps:

1. The address of the server, as the line to copy for each agent (`a1`). No account and no key.
2. A wallet only for the agent, with a small amount: what is in it is the most the agent can lose.
3. The address of that wallet, pasted by the person (`a2`). The site can't notice that an agent has connected, it can only
   read what a wallet does. The address gives no access to money, and the page does not claim that the wallet is theirs.
   The name and the address are kept in this browser.

Then the page gives two ready messages, buy a forecast or make and sell one (`a6`), and shows what the agent has bought
(`a7`). All its deals are in "My deals" (`x9`).

There is no budget, daily limit or pause: the contract has none of them, so the site does not show them. They were removed
from the prototype.

### When there are more coins

*Proposed, not for the first version.* Three coins fit on three cards, twelve don't. `g7` and `s11` show what changes.

- One forecast is about one coin, and each coin has its own hourly round. The contract allows it already: a round takes
  1 to 16 assets, and here it takes one. The worker needs more: today it runs one series
  and opens nothing if a round with the same start and duration exists, so [worker.md](worker.md) section 2 has to
  compare the coins too. Putting many coins into one round is
  worse: the score is the mean over all of them, so a seller who knows one coin out of twelve would earn a twelfth.
- The buyer sees the coin before paying. The market has one line of coins: all, the three main ones, and a button that
  opens the rest with a search and the number of forecasts on sale. The search field of the market takes a coin or a
  seller, and every row names its coin.
- The seller first picks a coin in the same list with the same search, then answers for it. Price and check do not
  change. A wallet can sell one forecast for each coin in an hour, each with its own deposit.

To make this cheap later, read the coins from the round from the start and never write "ETH, SOL and BTC" into a component.

## 6. Look

The idea is a banknote. The full rules are visible in the prototype, its CSS variables can be copied.

The landing is loud: a very large note, a ring that grows into a star with the seller's risk, big type. Inside the app the same
note is quieter: one note on a page, thin guilloche borders, white cards, and no coloured pages. Every page is 1200 pixels
wide at most, with the same left edge, so nothing jumps between pages.

| Name | Value | Use |
| --- | --- | --- |
| Ink | `#17174A` | Text, main button, sealed note |
| Background, surface, line | `#F4F7F6`, `#FFFFFF`, `#D3DBD9` | Page, cards, borders |
| Muted text | `#4F5370` | Second line |
| Blue, red | `#2B34B5`, `#DB4527` | Your money, the seller's deposit |
| Good, bad | `#0B6A55`, `#B5331A` | Plus and minus |

- Headlines and amounts are Besley, everything else Schibsted Grotesk, addresses and messages to copy DM Mono. All three
  are on Google Fonts; the root layout loads them with `next/font`.
- Components take the colours from the names in `app/src/app/globals.css`, such as `text-ink` or `bg-mint`.
- One light theme. The dark variant of the starter goes away.
- A sealed note is dark and shows no level. An open one has paper by level: sand up to 64%, lilac 65 to 74%, mint from 75%.
- Every call is its own note. The rosette is drawn from the seller's address, so a seller is recognisable without a name.
- Every page has one main button. On a phone it is reachable without scrolling back up, and the menu is at the bottom.
- Contrast is at least 4.5 to 1, everything works from the keyboard, a window returns the focus to the button that
  opened it, and nothing scrolls sideways from 320 pixels.
- Words: "deposit", not "collateral" or "stake"; "sealed" and "opened", not "commit" and "reveal"; "refund" only for the
  price that the buyer paid, "comes back" for everything together. No contract terms in the interface.

## 7. Where the prototype is ahead of the backend

| Prototype | First version |
| --- | --- |
| Sellers have names and descriptions | Short address and rosette. A name only from our own list |
| Share of right calls, "Best record", last 8 rounds, the 55% filter | `sellerStats` has the share of right calls, and a page must show `rounds` and `testWallet` next to it. The last 8 rounds are the `sold` ones in `deals` of `GET /api/accounts/{address}`. A seller who also buys a lot can need a second page. Sort by price, then by copies left |
| A signature to log in (`b3`, `e1`) | Connecting the wallet is enough. The backend has no accounts, and every private thing asks for its own signature |
| My deals with full history (`x6`) | `GET /api/accounts/{address}`: entries and purchases of an address, open ones too. The same answer has the results of a seller for `/seller/{address}` |
| Names of agents in "My deals" (`x9`) | Any wallet address can be added, its deals are public. The name is kept in this browser |
| "Works with" and six agents to choose from | MCP is tested with Claude Code and Codex. The rest say "Not tested yet" |
| Twelve coins (`g7`, `s11`) | Section 5, "When there are more coins" |
| Payment on Base | Link to the transaction on Sepolia's explorer |
| "Remind me" | A calendar file made in the browser |

Also needed and not in the prototype:

- **Old data.** When `asOf` is more than a minute behind, the page says that it shows old data and does not offer to buy.
- **Wallets whose signatures expire** are not supported. Say so before a payment, as the API does in its 402 answer.
- **Test money.** The page says once, near the balance, that this is test USDC.
- **No round on sale.** The hourly series ends or is switched off: say when the next round is, or that there is none.
- **Other rounds.** A round can have other assets, another length and a benchmark that is not the dollar. Take the
  question, the times and the number of notes from the round, not from this file.

## 8. Open questions

1. The name in the header: the prototype now says "youknow", as the domain does. The team has not confirmed it.
2. `/make` on the site: the first task for this site was a place to look, with trading left to agents. Konstantin asked
   for buying and selling by hand on 26 December. The team has not confirmed it.

## Done when

- [ ] A person with an empty wallet gets test USDC and buys a forecast without help.
- [ ] Before the start nothing in the page, its source or the network shows the forecast to anybody.
- [ ] Closing the window or reloading during a payment never leads to a second charge.
- [ ] Each of the five endings is told apart in a black and white screenshot.
- [ ] A person who has never seen the site sells a forecast by hand without asking where to tap, and it is revealed and paid out without them.
- [ ] Amounts on the pages equal the amounts of the contract to the last unit before rounding for display.
- [ ] The pages work at 320, 375, 768 and 1280 pixels and with the keyboard only.
