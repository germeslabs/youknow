# Local MCP server

An agent client starts this program over stdio and reads the market through it. It needs Node 26, and neither the desktop
app, a wallet nor Coinbase. Specification: [W03](../../../docs/specs/wallet/w03-stdio.md).

```sh
pnpm --filter @youknow/wallet build
claude mcp add youknow-local -- node "$PWD/wallet/dist/agent.js"   # Claude Code
codex mcp add youknow-local -- node "$PWD/wallet/dist/agent.js"    # Codex
```

| File | Responsibility |
| --- | --- |
| `main.ts` | The process: stdio in, stdio out |
| `create-server.ts` | The MCP server and its list of tools. A new tool of the market never appears by itself |
| `../tools/public-reads.ts` | `get_rules`, `list_rounds`, `get_round` |
| `../market/public/` | The HTTPS client of the market |

- Stdout carries only MCP messages. The log goes to stderr: the tool, the outcome code and the time, never arguments or
  answers.
- The address of the market is a constant. No argument, setting or environment variable changes it.
- `tests/server/` starts the built `dist/agent.js` with a fake network, so build before running these tests alone:
  `pnpm --filter @youknow/wallet test` does both.
