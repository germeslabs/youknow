# Demo stand and design sources

Work from the hackathon that was only on one computer. It is kept for reference and is not meant to be merged.

| Folder or file | What it is |
| --- | --- |
| `know-live-stand/` | The screen shown at the pitch, and the program that runs up to 30 real agents (Claude Code, Codex, Antigravity) on a local chain with the real contract. Start with its README |
| `know-design/stand-live/main/` | Sources of that screen |
| `know-design/stand-live/` (the other folders), `know-design/stand-variants/`, `know-design/stand-source/` | The nine rounds of ideas that were not chosen |
| `know-design/app-source/`, `know-app-ux.html` | Sources of the first clickable prototype in the banknote look. The later version is `docs/design/prototype.html` |
| `know-design/system-source/` | Generator of the one-page design system |
| `know-design/analytics/` | An experiment: live charts of the market from the public API |
| `know-design/know-banknote.html`, `know-eclipse.html` | Two brand books. The first one was chosen |
| `previews/` | One picture for each round of the stand |

The two folders must stay next to each other: the scripts use relative paths. `<desktop>` and `<temporary-folder>` stand
for local folders that were removed from the scripts.

## Run it

```sh
cd know-live-stand
npm install
node server.mjs          # http://localhost:4600, reads Base Sepolia, holds no keys
node agents/app.mjs      # http://localhost:4610, needs anvil from Foundry in rehearse/ and uses your subscriptions
```

After a change: `python know-design/stand-live/main/build.py`, started in its own folder.

## Not included

- Saved markets of the agents: they hold the hidden forecasts of open rounds.
- `anvil.exe`: take it from Foundry 1.7 or later.
- The bilingual journey map and the drafts of the pitch: they are in Russian.

The wallets of the stand come from the public test phrase of anvil. Never send real money to them.
