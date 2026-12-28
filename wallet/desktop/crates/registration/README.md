# youknow-registration

Registers the installed local server in the user settings of Codex and Claude Code, and removes it again. The desktop
service uses it. Requirements: [W17](../../../../docs/specs/wallet/w17-registration.md).

| | Codex | Claude Code |
| --- | --- | --- |
| Settings | `config.toml` in `CODEX_HOME`, else `~/.codex/` | `.claude.json` in `CLAUDE_CONFIG_DIR`, else `~/`. The old `.config.json` in the settings folder wins if it is there |
| Entry | `[mcp_servers.youknow]` | `mcpServers.youknow`, the user scope |
| Oldest supported version | 0.100.0 | 2.0.0 |
| Newest version checked | 0.180.0 | 2.1.358 |

The entry has the path of the executable and `--profile <value>`. The app gives the value, this crate does not read it.

This is Rust although the wallet service is TypeScript: it is part of the native setup that the owner approves, it has to
work before there is a wallet, and the settings can hold keys of other servers, which neither the page of the window nor
the service may read. It knows nothing about the market.

A client is there when its program or its settings are found. For Codex its folder is enough: it works for a long time without
`config.toml`, and an app started from the desktop does not see the programs of nvm. On macOS an app that runs from its disk
image or from a temporary place, because nobody moved it to Applications, registers nothing and says why.

## Rules

- **Only the server for agents can be registered.** The app passes the paths of its private programs, the wallet service
  and the Coinbase client among them, and `Launch::new` refuses each of them, also behind a link. An entry has no place for
  options of the runtime, and one that got some is no longer ours.
- **Nothing is written before consent.** `Registrations::plan` returns the exact entry and what it found, `register` writes
  it.
- **Only our entry changes.** Comments, order, line endings, the byte order mark, links, the mode and the group of the file
  stay. Comments above our entry stay too when it is removed, because they can be a server that the user switched off.
- **An entry is ours only if it starts exactly what the list says.** Time limits, tool lists and `enabled` may differ.
  With another command, variable, folder or unknown field it stays, and the owner is told.
- **What we registered is on a list,** a file of the app such as `~/.youknow/registrations.json`. It is written before the
  settings of the client, so a crash cannot leave an entry that nobody knows about. A damaged list is an error, not an
  empty one.
- **The host uses `ClientSettings`.** It implements `Registration` of the host: `find` prepares what the page "Agents"
  shows, and the write that the page can ask for is the very change that it showed.
- **Removal is what the service asks for with `remove_bindings`.** It goes through both clients even if one fails, and answers `delete_pending` until no entry of the profile is left. That
  is also the answer when somebody added to our entry and it still starts the wallet: the owner has to remove it.
- **The page "Agents" removes the entry of one client.** `find` prepares it as `removal`, separately from the entry to write.
  Only the record of this client leaves the list.
- **No second connection.** Another server with our name, our address or our program stops the registration, also in one
  project of Claude Code. This includes the remote server that the README of the repository tells people to add.
- **Direct access to a Coinbase wallet does not stop it,** but `Plan::access` then says `PublicReadsOnly`. The caller has
  to keep purchases off. `NoDirectAccessFound` is not a proof of isolation: `.mcp.json` and `.codex/` inside projects,
  plugins, managed settings and the shell of the agent are not read.
- **A failed change leaves the old file.** The file is exchanged as a whole and read again. For Claude Code we hold its
  own lock. Codex has none, so a write of Codex in the instant between our last comparison and the exchange can be lost.
- **Settings are never shown or logged,** because they can hold keys of other servers. Names of servers and paths of
  projects are for the window of the owner, not for the agent.

## A slow start of the server

A session can begin before our server is ready, and then its first request has none of our tools. Measured on Linux with a
server that starts after 3 seconds:

- **Claude Code** gets `"alwaysLoad": true` in the entry and waits up to 5 seconds. A broken server does not hold it up.
  2.1.358 needs this, 2.0.0 waits without it and accepts the field. Our tools are then never hidden behind its tool search.
- **Codex** waits 1 second. In a longer turn the next request already has the tools, but a short `codex exec` can end
  before. `required = true` would make it wait, and we do not write it: with a broken or removed server Codex 0.180.0 does
  not start at all. `mcp_optional_startup_grace_ms` is for all servers of the user, so it is not ours to change. A script can
  set it for one run: `codex exec --config mcp_optional_startup_grace_ms=10000 …`. 0.100.0 and 0.140.0 wait without it.

## Tests

`cargo test -p youknow-registration` uses temporary homes only. The check with the real programs is started by hand. It
needs Node and no account. `SERVER=/path/to/wallet/dist/agent.js` runs the real local server instead of the stand-in:

```sh
CODEX_BIN=$(command -v codex) CLAUDE_BIN=$(command -v claude) \
  cargo test -p youknow-registration --test real_clients -- --ignored
```
