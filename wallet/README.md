# YouKnow Wallet

`@youknow/wallet` is a private workspace package reserved for a local MCP server and a desktop setup window.
It has no executable, installer or dependencies yet.

The planned setup lets a user select their Coinbase CDP credentials in a native file picker.
The desktop service handles import and removal through the OS credential store. Credentials
stay out of the chat, MCP arguments, logs, project files and the [market server](../docs/specs/mcp.md).

An agent client such as Codex or Claude Code will launch the local server over stdio without a plugin.
The local server will call the market over HTTPS and use Coinbase CDP MCP locally through the wallet service.

| Directory | Planned responsibility |
| --- | --- |
| `desktop/` | Local setup, OS credential storage and purchase confirmations |
| `src/server/` | MCP lifecycle and stdio transport |
| `src/tools/` | Agent-facing market and wallet actions |
| `src/market/` | Client for the YouKnow market MCP |
| `src/security/` | Check the order, network, recipient, amount and nonce before signing |
| `src/wallet/providers/coinbase/` | Private client for Coinbase CDP MCP |
| `src/wallet/policies/` | Check the wallet's active spending and signing restrictions |
| `src/wallet/signing/` | Coordinate payment and forecast-opening signatures |
| `src/config/` | Non-secret settings such as the selected wallet profile |
| `tests/` | Setup, credential isolation and purchase flow tests |
