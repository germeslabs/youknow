# Unfinished changes

Work from the hackathon that was only on one computer. It is kept for reference and is not meant to be merged. Nothing
here is built, tested or used by the app.

| Folder or file | What it is | Base commit | What replaced it |
| --- | --- | --- | --- |
| `patches/sellers-first-charts.patch` | First version of the charts on the page of sellers | `817086ec` | #213 |
| `patches/sellers-ranking-bar.patch` | The table of sellers drawn with `RankingBar` of the UI kit | `797f95fa` | `SellerRanking` from #165 |
| `patches/start-page-opens-app.patch` | A start page with a link to the live deals beside "Connect your agent", and buttons that stay at the top of the screen while scrolling | `66b8a525` | the start page in `main` |
| `prototype-agents-only/` | The prototype on the evening of 26 December, when making a forecast by hand was taken out | `00a55e48` | `docs/design/prototype.html` |
| `first-scope.md` | The first scope: a price band as the product, before the rules in `docs/specs/contract.md` | | `docs/specs/contract.md` |
| `trading-agents/` | A copy of the test wallets of #236 for running at home: groups of five wallets, a shared pace below the limits of the API, and a lock against a second start | | #236 |
| `wallet-windows-checks/` | Scripts that start the real Codex and Claude Code against the wallet server with a stand-in for the model | `98039683` | the tests of #225 and #247 |

To look at a patch: `git switch --detach <base commit>`, then `git apply <patch>`.

`trading-agents/` needs `shared/src` of this repository as `src/shared`. It keeps its keys in
`~/.config/youknow-agents/wallets.env`, outside the folder. The scripts of `wallet-windows-checks/` ran in the root of a
checkout with an installed `wallet/`, and some paths in them must be set by hand.
