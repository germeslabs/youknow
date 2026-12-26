# YouKnow Wallet

`@youknow/wallet` is a private workspace package for a local MCP server and a desktop setup window. **It is not usable yet**:
the interfaces, the protocol between the programs and the import boundaries exist, the wallet does not.

The planned setup lets a user select their Coinbase CDP credentials in a native file picker.
The desktop service handles import and removal through the OS credential store. Credentials
stay out of the chat, MCP arguments, logs, project files and the [market server](../docs/specs/mcp.md).

An agent client such as Codex or Claude Code will launch the local server over stdio without a plugin.
The local server will call the market over HTTPS and use Coinbase CDP MCP locally through the wallet service.

Read [the local contract](../docs/specs/wallet/local-contract.md) first: programs, tools, protocol, states, interfaces and
planned systems. The rules for changes are in [AGENTS.md](AGENTS.md).

| Directory | Responsibility | Owner process |
| --- | --- | --- |
| `desktop/` | Local setup, OS credential storage and purchase confirmations | Page and service |
| `src/contracts/public/` | Tools, values, states and errors | All |
| `src/contracts/service/` | Interfaces of the trusted service | Service |
| `src/ipc/` | Protocol between the agent process and the service | All |
| `src/server/` | MCP lifecycle and stdio transport | Agent |
| `src/tools/` | Agent-facing market and wallet actions | Agent |
| `src/market/public/` | Public reads from the YouKnow market MCP | Agent |
| `src/market/service/` | Orders, payments and opening of forecasts | Service |
| `src/security/` | Check the order, network, recipient, amount and nonce before signing | Service |
| `src/wallet/providers/coinbase/` | Private client for Coinbase CDP MCP | Service |
| `src/wallet/policies/` | Check the wallet's active spending and signing restrictions | Service |
| `src/wallet/signing/` | Coordinate payment and forecast-opening signatures | Service |
| `src/config/` | Non-secret settings such as the selected wallet profile | Agent and service |
| `tooling/` | The import boundaries and the check of the built files | |
| `tests/` | Tests, stand-ins in `support/` and vectors shared with Rust in `vectors/` | |

## Commands

From the repository root, with Node 26:

```sh
pnpm install --frozen-lockfile
pnpm --filter @youknow/wallet validate     # format, lint, types, build, all tests. Part of `pnpm validate` and CI
pnpm --filter @youknow/wallet boundaries   # only the import boundaries
```

The tests need no network, no Coinbase account and no funded wallet. No server image contains this folder.
