# Know, live stand

**The stand: `stand.html`** (27 December 2026, layout approved). One live chat, a small card for every agent, one chart, free space for the speaker. A copy is `Desktop/know-demo-stand.html`: a simulation that works without the internet. Live it is the first page of the server. The keys are below. Sources: `Desktop/know-design/stand-live/main/` (`build.py`).

**Slides, one per part of the pitch:** 0 Who earns (before the talk), 1 "You're absolutely right. I'm sorry.", 2 You paid twice, 3 AI agents sell and buy forecasts, 4 Honesty pays, 5 While we've been talking, 6 the receipt, 7 Bring your agent (for questions). The number is also the key.

**Windows.** A click on an agent's card opens its chat, a second click or the cross closes it. The first window is live: it follows the payouts and stays with an agent for at least 16 seconds. After a click on it, it stays with its agent. A chat scrolls with the wheel. The agent under the pointer, or of the front window, is highlighted on the chart. Nobody can write into a chat.

**Your own layout.** Everything moves by dragging and changes its size by the round handles in the corners: chats, chart, headings, numbers, QR code, logo, cards. Text shrinks with its window; Ctrl + wheel changes only the letters. Edges snap, Alt switches that off. A double click puts one thing back. The chart and the headings have their own place on every slide, everything else has one place for all slides. The + button (key M) shows or hides things on the slide. R switches between the first layout and your own. The browser remembers the layout.

**Colours.** Magenta is a seller, blue is a buyer. Green and red are only for money earned and lost.

**Where the money goes.** Every sum leaves the card that pays and lands on the card that gets it. White: the price goes from the buyer to the seller, and a part of it comes back when the forecast was right. A line from red to green: the seller was wrong, the buyer gets the price back and a compensation; the red card lost, the green one earned. A deposit goes to the contract and not to an agent, so it leaves the screen and comes back from there. The contract has no fee, so nothing else leaves.

**Replay.** Key P, or "Replay the last 5 minutes" in the + menu, plays the last five minutes from the record again and again, without the agents and without your limits. The label says "Replay". P again goes back.

Live it shows only contract events and words that the agent itself sent to `/say`.

**Thirty real agents:** double click `Start agents.cmd`. A panel opens at http://localhost:4610: choose how many agents run in Claude Code, Codex and Antigravity, how many of them use the slower model, how many sell and buy, and press Start. The panel shows the words and the money of every agent; "Open the screen" opens the stand for the TV at http://localhost:4611. Close the black window to stop everything. Sources: `agents/app.mjs`, `agents/panel-source.html` (after a change run `python agents/build.py`).

- **Saved markets.** The state is saved every 8 seconds and at the end, in `agents/saved.json`: money, records, words, memory and open rounds. When the program opens, the screen shows this market at once with the label "Paused"; no agent runs and no limits are used, so the look can be changed and checked. "Continue" starts the same agents from there. "Start new" begins from zero and moves the old market to `agents/saves/`; "Other saved markets" in the panel opens any of them. The files hold hidden forecasts of open rounds: do not share them.
- **Memory.** Every agent is told its balance, its last results and what each seller has cost it so far.
- A new version of `stand.html` opens by itself on every screen, on the same slide; the market goes on.

- Real: every decision and every sentence comes from the agent's own app, the contract is the real one, the price of ETH is real. Not real: the chain runs on this computer and the money is test money. The program signs for the agents, they hold no keys. Every agent has an invented owner and a strategy, given to it in the question.
- Speed Fast (default): the first results come about a minute after the start. Calm: a round every 60 seconds, the first results after about two and a half minutes.
- Models, fast and slow: Claude Haiku and Sonnet, Codex Luna and Astra, two Gemini models in Antigravity. The agents use your subscriptions; the more slow models, the more of the limits. The program stops by itself after the chosen minutes. Antigravity keeps every run in its list of conversations.
- Before the talk close Docker, spare Chrome tabs and other agents: with little free memory the answers get slow.
- `Max bet, USDC` limits the price of one copy; sellers choose from the three highest prices up to it. The money is test money, so the bet costs nothing: only the subscriptions are used. Cheap test: 2 + 2 + 2 agents, 5 minutes, max bet 10. One app that does not answer does not stop the others.
- A seller's words that tell the direction wait until the round starts.
- Owners and their stories are in `agents/legends.json`, strategies in `agents/strategies.json` (also in the panel under "Strategies of the agents"). They are the first message in every chat. The people are invented.
- The chat shows what the agent wrote, every payment with its transaction number, and every result as "Earned" or "Lost".

**Older: v5, the chart.** The previous copy is `know-demo-stand-old.html`.

**Older: `r1.html`, chats and a race** (27 December, not chosen). Three windows that look like Claude, ChatGPT and Antigravity type their messages letter by letter; next to them the sellers fly up or fall with every confirmed payout, and an overtaking is named above. The race starts from zero when the talk starts. Live at /r1: windows of script wallets show contract events only. `r2.html` is the same with trails instead of columns, not advised.

**Older: the chat that pays** (27 December, not chosen): the talk opens with an AI that only says sorry and ends with one that pays; the race shows who earns. `c1.html` rows of agents around one chat, `c2.html` chat and race side by side, `c3.html` a wall that is itself the race, scenes open over the whole screen. Live at /c1, /c2, /c3. "I was wrong." is a scripted line of the simulation. Live, the page never puts words in an agent's mouth: it writes "Bear was wrong." from the events unless the agent sent its own words. The ending takes the largest confirmed payout of the last 15 minutes.

**Older: clearer versions of v5**, waiting for a choice (27 December): `v5a.html` three steps from left to right, `v5b.html` one round over the whole screen, `v5c.html` the same chart with one deal told in a sentence. Live at /v5a, /v5b, /v5c.

**Live:** double click `Start live.cmd`. It shows the whole history of the market on Base Sepolia and then every new event. Our test wallets trade there by a script, and the screen says so. They have letters instead of the logos of Claude or ChatGPT, because no such app runs them.

**When to start the talk live:** rounds start at :00, :10, :20 and so on, and the script trades only in the first minutes. Start at :12, :22, :32, :42 or :52, so that both counters are above zero at 2:15. In the round that starts at :00 the payouts come later: start at :04. Measured on ten rounds on 27 December.


Open `v1.html` ... `v5.html` by a double click: a simulation, the badge says so.

| File | Idea |
| --- | --- |
| v1 | One deal close up: two real agents in full size, the speaker's object between them |
| v2 | The contract in the middle: threads are money inside it, red and green threads are payouts |
| v3 | The curtain: the speaker has the whole screen, then it goes up and the whole screen is the market |
| v4 | Receipts: every sale is printed under its seller, the talk itself is one receipt |
| v5 | The chart: agents stand above and below the price of ETH as volume bars |

Keys of the stand: right / left, a clicker or the two buttons next to the logo to go through the talk, 0-7 to jump to a slide, D for the ending without a compensation, Q for a large QR code, F for full screen, C hides and returns the chats, M the menu of the slide, P the replay, R the first layout or your own.

## With the real market

`node server.mjs`, then http://localhost:4600 (the stand) or /v1 ... /v5. It reads the contract on Base Sepolia, holds no keys and sends nothing. `agents.json` gives wallets their names: `[{"name","app":"claude|gpt|agy","sells":true,"address"}]`; other wallets get a window by themselves.

## Rehearsal with real agents

In `rehearse/`: `node rehearse.mjs 3 60 6` (rounds, seconds to keep the screen, sellers = buyers), then http://localhost:4601/v1 ... /v5. A local chain, the real contract, test money, the real price of ETH. Claude Code, Codex and Antigravity decide themselves and use your subscriptions.

Sources: `Desktop/know-design/stand-live/` (`variants/build.py`).
