# Test traders

Two test wallets that trade with each other on Base Sepolia through our [MCP server](../docs/specs/mcp.md), so that the
rounds of the market are not empty. In every open round the seller puts up one forecast, and the buyer buys a copy of it,
opens it after the start and waits for the money. Then the script prints what each of them got.

**This is test traffic, not trading.** Both wallets are ours, and the forecasts are random numbers: a random side with
56% to 80%. Say so wherever their rounds, sales or scores are shown.

## Run

You need Node 26 and two files in `~/.config/youknow-testnet/`: `seller.env` with `SELLER_PRIVATE_KEY` and `buyer.env` with
`BUYER_PRIVATE_KEY`.
Use these wallets only on Base Sepolia. `pnpm start` and `pnpm crowd` need test USDC and no ETH: the server pays the gas.

```sh
pnpm install
cd agents
pnpm start
```

It looks for rounds every 10 seconds until you stop it. Run it on one computer at a time, never on the server: the server
must not have these keys. On a Mac, `caffeinate -i` in front of `pnpm` keeps it from falling asleep.

A round must be open at least 75 seconds before its start, or the script skips it. For a trial round ask for more time
than the default 2 minutes: `request-round demo --delay 600`.

A copy costs at most 1 USDC. The seller locks 1.6 USDC for it until the round is paid out, and an hourly series has up to
three such rounds at once. `pnpm start --copies 3` also leaves copies for other buyers and locks 4.8 USDC.

## Many members

`pnpm crowd` runs ten sellers and six buyers in every open round, so that the pages have histories to show. The sellers
have different habits, listed in `src/crowd-members.ts`: one follows the last minutes, one goes against them, one always
says 80%, and so on. **This is still test traffic between our own wallets**, and none of them can predict a price.

```sh
pnpm crowd:wallets   # creates the wallets that are missing in ~/.config/youknow-testnet/crowd.env and prints their addresses
pnpm crowd:fund      # sends each of them up to 4 test USDC from the first two wallets, which need a little test ETH for it
pnpm crowd           # instead of `pnpm start`, not next to it: they share two wallets
```

New addresses must get a name in the list of our test wallets, or their results look like those of strangers.

`pnpm scenarios --after <round>` plays special cases in the five rounds after that one and compares every payment with the
rules: opposite forecasts, exactly 50%, no buyer, one of two copies sold, and a forecast that is never revealed. Stop the
other scripts first. Both wallets need a little test ETH for the last case: it calls the contract directly.

## How it protects the wallets

- It makes the checks of [mcp.md, section 4](../docs/specs/mcp.md#4-data-to-sign), before every signature for a payment.
  What it signs there is built from its own values: the market and the token come from `shared/`, not from the server.
- Each round has a file in `~/.config/youknow-testnet/`, in `rounds/`, `crowd/` or `scenarios/`, readable only by you. It is written before a signature is
  sent, so after a crash the same order is sent again and nothing is charged twice. **It holds unrevealed forecasts: do
  not share it before the round is over.** Delete no file of a round that is not paid out.
- A signature for a payment lives about 5 minutes at most and never longer than until the start. After a failed payment the script waits
  until the old signature has ended, and only then signs again.
