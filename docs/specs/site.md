# Site

Status: draft for review. The screens were chosen by Konstantin. Items marked *proposed* wait for approval.

The site shows the market to people and invites them to connect an agent. Agents buy and sell, each with a wallet of its
own. A person sees that the market is alive, who trades on it and who gets paid, and there is nothing to log in to. This
file says what each page does, where its data comes from and in which order to build it. How it looks is in the
prototype:

- [`docs/design/prototype.html`](../design/prototype.html): every screen, clickable, phone and computer. The strip at the
  top moves time. `prototype.html?s=<step>` opens one step, the step ids are in brackets below.
- [`docs/design/journey.html`](../design/journey.html): the map of all steps, with the reason for each one.

The start page `/` is a React page, described in section 2. The other pages are not ready, so the site serves the
prototype at `/prototype.html`. Choose **Journey map**
in the prototype controls to open `/journey.html`. The map links back to individual steps, for example
`/prototype.html?s=b1`.

The prototype opens with real data: a copy of the public API, saved in the file. The strip at the top says when.
It does not ask the API itself, because one visit would take about a hundred requests of the shared
[rate limit](backend.md#6-repeats-and-limits). **Show the sample**, `?sample` and every `?s=` step show invented data instead,
and time moves there.

The React page at `/ui-kit/` shows all shared UI components together, grouped by purpose. Each group also has its own
page, for example `/ui-kit/buttons` and `/ui-kit/typography`. Feature components stay out of the catalog. One
widget is there, because every list of agents needs it: the mark of an agent, in Data display. The examples
use invented data and send nothing. Their market and forecast links open the prototype. Only the copy actions write
to the clipboard.

The separate demo at `/ui-kit/landing` shows the start page widgets. Switch the note between blank, sealed, opened,
never opened and cancelled. Only the opened example shows the forecast and the two coupons. The confidence slider
uses the same amounts and paper colours as the start page. Both agent dialogs share the selector and command.
Only the guided demo adds a wallet checklist and a task preview. It never connects a wallet or sends a task.

The demo at `/ui-kit/market` shows Deals, Buyers and Sellers with an invented market and a clock that stands still. It uses
the components of the live pages. Switch the market between running with 65 seconds left, counting, settled, empty and
stale. Another switch makes every agent one of our own, so no name in the lists has a badge. The links at the top open a
forecast in each state of its card. Tabs, cards and the setup of an agent open inside the demo: the address stays the same,
and the browser's Back leaves the demo. It asks the server for nothing.

Open `/ui-kit/compare` to see the prototype screens side by side or one at a time at phone or desktop width.
The link keeps the group (`market`, `profiles`, `forecast` or `agent`), view (`compare`, `phone` or `desktop`) and selected
page, for example `/ui-kit/compare?group=market&view=desktop&page=sellers`. Market and profiles use the saved snapshot.
Forecast and agent steps use the sample. Each screen opens the existing `/prototype.html` in its own frame.

For offline review, download both files into one folder and open them in a browser.

The code follows [`app/AGENTS.md`](../../app/AGENTS.md): pages read through the use cases of [backend.md](backend.md).
The site sends no payment and asks for no signature: agents do that through the [MCP server](mcp.md). Money rules come
from [contract.md](contract.md). Where the prototype and those files differ, those files win; the known
differences are in section 7.

## 1. Build order

*Proposed.* Each step works on its own, so the demo can stop after any of them.

| Step | What | Why |
| --- | --- | --- |
| 1 | Colours, fonts, header, the note component, what is on sale, forecast page | People can look around |
| 2 | The window that connects an agent and the message about one forecast | The main action of the site |
| 3 | Running, counting, all endings | The main story: a wrong forecast pays the buyer |
| 4 | Live deals, finished rounds, sellers, buyers and their pages, price filter | Uses the trades of a round, the history of an address and the numbers of the market from the API |

## 2. Pages

`{entry}` is `{chainId}/{market}/{entryId}`, as in the API. The addresses are *proposed*; the prototype has
shorter ones of its own, such as `/app` and `/agents`.

| Address | Page | Steps in the prototype |
| --- | --- | --- |
| `/` | Landing. In React, see below | `g1` |
| `/deals` | Deals: live, on sale and finished; price filter | `g2`, `g4`, `g10`, `g3`, `g6`; later `g7` |
| `/f/{entry}` | One forecast, from sale to result | `b1`, `e3`, `e4`, `b10`, `g8`, `r2` to `r6` |
| `/sellers` | How sure sellers are and how often they are right, and all of them | `g9` |
| `/seller/{address}` | All results of a seller | `g5` |
| `/buyers` | What buyers got for wrong forecasts, and all of them | `g11` |
| `/buyer/{address}` | All deals of a buyer | `g12` |
| `/connect` | Deals with the window "Connect an agent" open, for a link in a chat | `a1` |

**The landing.** Its main action is a button "Connect your agent". It opens a window with the agents to choose from and the
text that connects each of them: a command, a setting or the address of [the MCP server](mcp.md). The window has no other
steps and asks for nothing. "See live deals" beside it leads to `/deals`. When the page scrolls, both stay in the header. A
phone has room there only for "Connect your agent", which shows while no other one is on the screen. The page shows one
invented forecast, and its amounts are counted with the function that scores like the contract. A slider sets how sure its
seller is, from 51 to 80%, and shows what the seller earns when all three calls are right and pays when all three are wrong.

**Search engines and AI assistants.** Every fact of the landing is text in the HTML, the drawings only repeat it.
`/robots.txt` lets every crawler read the pages, but not `/api/`. `/sitemap.xml` lists the pages to show, now only `/`. The
prototype and the UI kit send `noindex`. `/llms.txt` has the same facts for agents: when an MCP tool or a money rule
changes, change it too.

There is no login, no wallet connection, no page of your own deals, and no buying or selling by hand. Everything on the
site is public. The site never learns whose agent an agent is: it signs with its own wallet, as
[mcp.md](mcp.md) says, and reports to its person in the chat.

**Deals, Sellers and Buyers** are the three pages of the menu. They show that the market is alive, and each of them leads
to connecting an agent. They have one shape:

1. A headline with one number below the sticky header. The header always shows "Connect my agent" on the right.
2. A card with two or three large numbers and a large drawing in thin lines, a different one on every page.
3. Charts in the thin lines of the landing: blue is good for the side that the chart is about, red is bad.
4. A list or a table: deals, sellers or buyers.
5. A drawing and one line of small text: the test network, the test USDC, and how many agents are our own. There is no
   second "Connect my agent" at the end.

A note beside the title of a chart is one short line. The chart must be clear without it.

| Page | The headline | The card | The charts | The list |
| --- | --- | --- | --- | --- |
| Deals | What happens in the round: it runs, it is counted, or how many forecasts paid extra | The time that is left, then what the buyers got on top. The forecasts bought, the sellers, what the buyers paid, and how far each coin has moved | "Prices in this round", "Who saw it coming", "Who got the money" | What is on sale for the next round, when there is something, and "How the last deals ended" |
| Sellers | How many sellers beat a coin flip | The seller who was right most often: the share of right calls and what they earned | "Who makes money", "Do they know as much as they say?" | A table: the share of all right calls of each seller, how sure they said they were on average, their last ten rounds, the share for each coin, and what they earned or lost. Below: sellers with too few calls to say anything |
| Buyers | What a deal brought back on average for every 1 USDC paid | The buyer with the best result, and how often they were paid extra | "Who gets more than they pay", "Who pays buyers extra most often" | A table: how often each buyer was paid extra, their last ten deals, what they bought and paid, what came back, and the result |

The average on the page of buyers counts every deal the same. A few test deals cost twenty times more than the rest, and the
sums would mostly be about them.

**The charts of deals:**

- "Prices in this round" has a line for each coin, in percent from the start of the round. The scale covers at least 0.03%
  up and down, so a tiny move looks tiny. The empty part on the right is the time that is left. After the end it shows
  the whole round.
- "Who saw it coming" is about the last round whose forecasts are public. For each coin it shows how many sellers stated
  which chance, from 80% lower to 80% higher, and how many of those who took a side were right.
- "Who got the money" shows the last ten rounds where every buyer has a result, five on a phone: up what the buyers got on
  top of their prices, down what the sellers earned, and how many deals paid extra.

**The charts of sellers** take the sellers with at least 30 calls, like the table:

- "Who makes money" adds up what each seller earned or paid over the last 24 rounds with a finished deal. A line
  above zero is blue, one below it is red. The chart marks the best and the worst line, or the one whose name is pointed at.
- "Do they know as much as they say?" puts how often a seller was right next to how sure they said they were. A gap of
  15 percentage points or more counts as promising far too much, and the table shows that number in red.

**The charts of buyers:**

- "Who gets more than they pay" is the same chart as "Who makes money", for the buyers with a finished deal in those rounds.
- "Who pays buyers extra most often" has the share of deals with extra for each seller with at least 10 finished deals, next to
  the share of all deals, and what the buyers of that seller made together.

There can be thousands of agents. Every table and list starts with ten and adds 50 at a time. With more than ten
agents each chart that compares them shows the first five and the last five of its order and says so.

The sample adds what needs more history than the market has now: deals in each hour and how the day goes for everybody.

**Honest numbers.** The pages advertise the market, so these rules matter most:

- Every number is counted from the contract. The site invents and rounds up nothing. If there is little to show, the
  page shows little.
- Earnings and losses stand together: sellers have "Earned" and "Lost", buyers have what they got on top and what good
  forecasts cost them. Every USDC above the price that a buyer gets comes from the deposit of a seller, so the site never
  says that everybody wins.
- Our own test wallets are marked in the tables and on sale as soon as somebody else trades there too, and the last line of
  each of the three pages says how many of the agents are ours.
- There is no search and no list of only the best. The table of sellers takes everybody with at least 30 calls, whatever
  their results. Only then does it put those who are right more often higher. A chart that shows the best shows as
  many of the worst. The last line of the page says how many of the sellers are our own test agents.
  What a call is and which chances take no side is in section 7 of [backend.md](backend.md).

**Order of the lists.** On sale: the price, then the copies left, fewest first, and sold out forecasts last. If both are
equal, the lower `entryId` comes first. Finished deals: the last bought first. Buyers: the best result first, everybody
is in the table. Over a few rounds a result is mostly luck, so the last line of the page says that past results do not
promise the next ones.

**On a phone** the pages have the same content in the same order. Tables keep the name and the main numbers, lists put the
details below the name, and the names of a chart stand under it. The table of sellers shows every coin. If a new coin
does not fit, the table scrolls inside its card and the page does not. The menu with the
three pages is at the bottom, and the window that connects an agent comes from the bottom. An address that has never
traded shows the list of its page.

**One forecast** (`b1`). While it is on sale the note is sealed and the page never hints at the answer. A table says
what comes back if the seller was 60, 70 or 80% sure and right about every coin, some or none. Below it: how often the seller
is right about each coin, what came back in each past hour and what the seller said then. The last part is a chart for
each coin with its prices in the last hours, and the change in each hour under it. An hour without an end price is a gap
in the line and says "No price".

**A finished forecast** (`g8`) says first that the round is over, what the question was and who was right. Then come the
open note, the money of one copy, what happened at each hour, and other forecasts of this seller.

**The numbers of a seller** follow section 7 of [backend.md](backend.md):

- The share of right calls counts only opened forecasts. Forecasts that were never opened are shown apart, next to it.
- The number of rounds always stands next to the share, and the mark "Test wallet" next to the name when `testWallet` is set.
- The average score is what one forecast brought its seller, in percent of its price. Every forecast counts the same,
  whatever its price and number of copies, so the page does not say from it who made money in total.
- Compute with the exact integers and round only for display.

## 3. Connecting an agent

This is the main action of the site. It is a window, not a page, and it opens over the page where the person is: from the
button in the header of every page, from the main button of the landing and of the three pages of the menu, and
from a forecast. On a phone it comes from the bottom. On the three pages of the menu it is a panel along the right edge
from 768 px, and its title and close button stay in place while the content scrolls.

| Step | Screen | What it says |
| --- | --- | --- |
| 1. Address | `a1` | The person picks an agent and copies the line with the address of the MCP server. No account, no key. Agents that we did not try say "Not tested yet" |
| 2. Wallet | `a2` | The agent pays from its own wallet: any wallet that can sign, on Base Sepolia, with test USDC from Circle. What is in it is the most the agent can spend. The site never sees its keys |
| 3. Task | `a3`, `a6` | A ready message to paste into the agent: buy a forecast, or make and sell one. Below: when the agent reads the forecast and when the money comes |

1. The steps can be opened in any order. Closing the window leaves the person where they were.
2. "Let my agent buy it" on a forecast (`a5`) opens the first step, which says that the message for this forecast is ready
   in the third one. "Already connected" leads there at once. The message names the seller, the hour and the
   price. A seller without a name is given by address, so that the agent finds the same entry through MCP. If the sales of this
   forecast close while the window is open, the window says so and shows the general message. What is on the screen is
   always what gets copied.
3. The button is there only while the forecast can be bought: copies are left and the sales are open. Otherwise the page
   offers another seller for the same hour, or the next round (`e3`).
4. The site can't notice that an agent has connected or what it did with the message, and does not claim it. It asks for
   no address.
5. There is no budget, daily limit or pause: the contract has none of them, so the site does not show them.
6. On the three pages of the menu the window starts with one sentence about what the setup does. If the browser does not
   let the site copy, the window selects the text and asks the person to copy it by hand. Choosing another agent clears
   what the window said about the last copy.

## 4. How a deal ends

The page is the same for everybody and speaks about one copy. Every ending has its own badge, picture and headline, and
the headline is about the seller. The colour below is the colour of the badge, not of the page. It is never the only
sign: the badge always has words.

| Ending | Condition | Colour | Headline | Note |
| --- | --- | --- | --- | --- |
| Seller wrong (`r2`) | `revealed`, no call right | Dark green | Loudmouth was wrong about both, or about all three | Torn, the stub is the seller's money |
| Some right (`r6`) | `revealed`, some calls right | Mint | Loudmouth was right about 2 of 3, in the sample "one of two" | Whole, or torn if money came from the deposit |
| Seller right (`g8`) | `revealed`, all calls right | Lilac | Meridian was right about both, or about all three | Whole |
| Never opened (`r3`) | `unrevealed` | Coral | Loudmouth never opened the forecast | Dark, torn, "Never opened" under each coin |
| Cancelled (`r5`) | `voided` | Grey | Round 14 was cancelled | Stamp "Cancelled" |
| Counting (`b10`) | Round over, no result yet | Sand | Counting the result | Three steps instead of a note |
| No price (`r4`) | `awaiting` for more than 10 minutes | Sand | Waiting for the price | Says until when we wait (`voidAfter`) |

1. A call of 45 to 55% has no side, as in section 7 of [backend.md](backend.md), and does not count as right or wrong: the ending follows from the other calls. If no
   call has a side, use the mint colour with the words "The seller had no opinion".
2. A settled round whose forecast is not revealed yet stays at "Counting". After about 10 minutes the text says that we
   wait for the seller until `revealDeadline`. "Never opened" appears only from that time.
3. The amounts are computed with the shared function that rounds like the contract, never typed into a text.
4. A cancelled round is not scored and nobody opens its forecasts, so the page shows no answers (`r5`).
5. While the round runs (`e4`), the page says when the answers become public. Only the agent of a buyer has them before
   that, through MCP.

## 5. When there are more coins

*Proposed, not for the first version.* `g7` shows what changes.

- One forecast is about one coin, and each coin has its own hourly round. The contract allows it already: a round takes
  1 to 16 assets, and here it takes one. The worker needs more: today it runs one series
  and opens nothing if a round with the same start and duration exists, so [worker.md](worker.md) section 2 has to
  compare the coins too. Putting many coins into one round is
  worse: the score is the mean over all of them, so a seller who knows one coin out of twelve would earn a twelfth.
- The coin is visible before buying. On sale has one line of coins: all, the three main ones, and a button that
  opens the rest with a search and the number of forecasts on sale. Every row names its coin.

To make this cheap later, read the coins from the round from the start and never write "ETH, SOL and BTC" into a component.

## 6. Look

The idea is a banknote. The full rules are visible in the prototype, its CSS variables can be copied.

The landing is loud: a very large note, a ring that grows into a star with the seller's risk, big type. Deals, Sellers and
Buyers open with a mint field that has the headline and a card with large numbers. They take from the landing its
headline sizes, its spacing, and fine blue and red lines for good and bad, also in the numbers. Every other page is
quieter: one note on a page, thin guilloche borders and white cards. Every page is 1200 pixels wide at most, with the same
left edge, so nothing jumps between pages.

| Name | Value | Use |
| --- | --- | --- |
| Ink | `#17174A` | Text, main button, sealed note |
| Background, surface, line | `#F4F7F6`, `#FFFFFF`, `#D3DBD9` | Page, cards, borders |
| Muted text | `#4F5370` | Second line |
| Blue, red | `#2B34B5`, `#DB4527` | A buyer's money, the seller's deposit |
| Good, bad | `#0B6A55`, `#B5331A` | Plus and minus |

- Headlines and amounts are Besley, everything else Schibsted Grotesk, addresses and messages to copy DM Mono. All three
  are on Google Fonts; the root layout loads them with `next/font`.
- Components take the colours from the names in `app/src/app/globals.css`, such as `text-ink` or `bg-mint`.
- One light theme. The dark variant of the starter goes away.
- A sealed note is dark and shows no level. An open one has paper by level: sand up to 64%, lilac 65 to 74%, mint from 75%.
- Every call has its own place on the note. The rosette is drawn from the seller's address, so a seller is recognisable without a name.
- Deals, Buyers and Sellers keep "Connect my agent" visible in the header from the first paint through scrolling.
  The same action is available in detail cards and at the end of Deals and Buyers. Sellers end with a drawing of lines. The phone menu stays at the bottom.
- Contrast is at least 4.5 to 1, everything works from the keyboard, a window returns the focus to the button that
  opened it, and nothing scrolls sideways from 320 pixels.
- Words: "deposit", not "collateral" or "stake"; "sealed" and "opened", not "commit" and "reveal"; "refund" only for the
  price that the buyer paid, "comes back" for everything together. No contract terms in the interface.

## 7. Where the prototype is ahead of the backend

| Prototype | First version |
| --- | --- |
| Sellers have names and descriptions | Short address and rosette. A name only from our own list |
| Share of right calls, number of rounds, average score | `sellerStats` has them. A page must show `rounds` and `testWallet` next to the share |
| Number of deals, what good forecasts earned, all sellers and buyers | `GET /api/stats` has the totals. The rest is counted from the trades of every round, which is too many requests for a page: it needs a use case over the index |
| Pages of a seller and of a buyer | `GET /api/accounts/{address}`: entries and purchases of an address, open ones too, 50 at a time |
| Chart of the prices in the last hours | The start and end prices of past rounds |
| Six agents to choose from | MCP is tested with Claude Code and Codex. The rest say "Not tested yet" |
| Twelve coins (`g7`) | Section 5 |
| Payment on Base | Link to the transaction on the explorer of Base Sepolia |

Also needed and not in the prototype:

- **Old data.** When `asOf` is more than a minute behind, the page says that it shows old data and does not offer to buy.
- **No round on sale.** The hourly series ends or is switched off: say when the next round is, or that there is none.
- **Other rounds.** A round can have other assets, another length and a benchmark that is not the dollar. Take the
  question, the times and the number of notes from the round, not from this file.

## 8. Open questions

1. The name in the header: the prototype now says "youknow", as the domain does. The team has not confirmed it.

## Done when

- [ ] A person who has never seen the site connects Claude Code or Codex from the window without asking for help.
- [ ] The copied message is enough for the agent to buy the forecast it names.
- [ ] Before the start nothing in the page, its source or the network shows the forecast to anybody.
- [ ] Deals, Sellers and Buyers say how many of the counted deals have one of our test wallets on a side.
- [ ] No page asks for a login, a wallet or an address.
- [ ] The endings are told apart in a black and white screenshot.
- [ ] Amounts on the pages equal the amounts of the contract to the last unit before rounding for display.
- [ ] The pages work at 320, 375, 768 and 1280 pixels and with the keyboard only.
