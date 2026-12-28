# YouKnow Wallet

`@youknow/wallet` is a private workspace package for a local MCP server and a desktop setup window. **It is not usable yet**:
the interfaces, the protocol between the programs and the import boundaries exist, the wallet does not.

The planned setup lets a user select their Coinbase CDP credentials in a native file picker.
The native part of the desktop app handles import and removal through the OS credential store. No TypeScript program gets the
credentials, and they stay out of the chat, MCP arguments, logs, project files and the [market server](../docs/specs/mcp.md).

An agent client such as Codex or Claude Code launches the local server over stdio without a plugin. The local server reads
the market over HTTPS. Purchases and the opening of forecasts go through the wallet service of the desktop app, and they are
off: the wallet stays at public reads, see [the decision](../docs/specs/wallet/isolation-results.md).

Read [the local contract](../docs/specs/wallet/local-contract.md) first: programs, tools, protocol, states, interfaces and
planned systems. [The desktop app](desktop/README.md) has its own guide. The rules for changes are in [AGENTS.md](AGENTS.md).

| Directory | Responsibility | Owner process |
| --- | --- | --- |
| `desktop/src/` | Setup window | Page |
| `desktop/src-tauri/`, `desktop/crates/` | Window, OS credential storage, consent, start of the service and the Coinbase CLI | Native host |
| `src/contracts/public/` | Tools, values, states and errors | All |
| `src/contracts/service/` | Interfaces of the wallet service | Service |
| `src/ipc/` | Protocol between the agent process and the service | Agent and service |
| `src/ipc/host/` | Protocol between the service and the native host | Service |
| `src/server/` | MCP lifecycle and stdio transport | Agent |
| `src/tools/` | Agent-facing market and wallet actions | Agent |
| `src/market/public/` | Public reads from the YouKnow market MCP | Agent |
| `src/market/service/` | Orders, payments and opening of forecasts | Service |
| `src/security/` | Check the order before signing and the opened forecast after it | Service |
| `src/wallet/service/` | Start of the service, answers to agents, purchase | Service |
| `src/wallet/storage/` | Journal of purchases in SQLite | Service |
| `src/wallet/signing/` | Coordinate payment and forecast-opening signatures | Service |
| `src/wallet/blockchain/` | Independent reads of the blockchain | Service |
| `src/wallet/providers/coinbase/` | Private client for Coinbase CDP MCP | Service |
| `src/wallet/policies/` | Check the wallet's active spending and signing restrictions | Service |
| `src/config/` | Non-secret settings such as the selected wallet profile | Agent and service |
| `desktop/packaging/` | Installers for three systems, see [W18](../docs/specs/wallet/w18-packaging.md) | |
| `tests/acceptance/` | The installed app with the real Codex and Claude Code, see [W19](../docs/specs/wallet/w19-acceptance.md) | |
| `tooling/` | The import boundaries and the check of the built files | |
| `tests/` | Tests, stand-ins in `support/` and vectors shared with Rust in `vectors/` | |

## Commands

From the repository root, with Node 26:

```sh
pnpm install --frozen-lockfile
pnpm --filter @youknow/wallet validate     # format, lint, types, build, all tests. Not part of `pnpm validate` or CI
pnpm --filter @youknow/wallet boundaries   # only the import boundaries
pnpm --filter @youknow/wallet desktop:package   # the unsigned installer of this system, in desktop/target/candidate/
```

The tests need no network, no Coinbase account and no funded wallet. No server image contains this folder.
