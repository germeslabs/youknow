# Desktop app of the wallet

One window for the owner, and the native host of the [wallet service](../src/wallet/service/). No wallet can be connected
with it yet: the parts for import, consent and the Coinbase CLI are in the build, and `Desk::new` holds them back until it is
proven that only this app can sign. Every purchase is refused. `src-tauri/tests/gates.rs` guards that.

| Folder | Contents |
| --- | --- |
| `src/` | The page, React. It shows a `View` from `src/contracts/public/view.ts` and has no other access |
| `src-tauri/` | The app: window, commands of the page, settings in `~/.youknow/wallet.json` |
| `crates/ipc/` | Frames, values and the socket or pipe where agents connect |
| `crates/host/` | Starts the service, brings the agents to it and does the native work that it asks for |
| `fixtures/views.json` | Every state of the page. TypeScript and Rust test that they read the same |

## How it works

1. The app opens the socket `~/.youknow/run/<installation>.sock` (a named pipe on Windows) for this user only. It never opens
   a port.
2. It starts `runtime/service.js` on `runtime/node`. The environment of the service holds only the home and temporary folders.
3. The host asks the system which program an agent is, and passes its messages on unread. The service answers them.
4. A service that ends is started again after a pause. Agents wait for it or connect again, and open approvals are void. The
   next one starts only after the last one is gone, so the journal never has two owners.
5. When the app ends, also by a crash, stdin of the service closes and the service ends.

The page can only ask: for the file picker, for one of the listed addresses, for another check, for the prompt of a waiting
request and for one of the changes that connect an agent client. A button carries the generation that it was drawn for, and
an older one is refused. The request on the page comes from the host. A request that the service writes into a view is
dropped.

What is held back: `Held` and `Unproven` in `Desk::new` and `NoOwnerCheck` in `consent_desk` (`src-tauri/src/lib.rs`), and
`hasTestSignature` of the service (`src/wallet/service/main.ts`). Each one refuses.

## Commands

You need Rust from `rust-toolchain.toml` and the [system packages of Tauri](https://v2.tauri.app/start/prerequisites/). From
the repository root:

```sh
pnpm --filter @youknow/wallet build           # the page, the service and its Node: needed before any cargo command
pnpm --filter @youknow/wallet desktop         # the app with a page that reloads
pnpm --filter @youknow/wallet desktop:build   # the finished app in desktop/target/release, without an installer
pnpm --filter @youknow/wallet test:native     # the finished app, its service and real agents as processes
pnpm --filter @youknow/wallet test:window     # an installed package: the test reads and presses its real window
pnpm --filter @youknow/wallet desktop:markers # a build that takes made-up keys, only for the next command
pnpm --filter @youknow/wallet test:markers    # looks for them in all that the running app shows, writes and sends
cd wallet/desktop && cargo test --workspace
```

`test:native` needs a desktop session. On a server: `xvfb-run -a dbus-run-session -- pnpm --filter @youknow/wallet
test:native`. It uses a temporary home folder and never touches a wallet of yours.

`test:window` installs a package, so use a clean machine. `CANDIDATE` is a folder with one installer, `CLIENTS` a folder where
npm has installed Codex and Claude Code, and `EVIDENCE` a folder for the screenshots. On Linux it also needs the packages
named in `tests/window/linux.ts` and `tests/window/owner.ts`.

To look at one state of `fixtures/views.json`, build with the feature `simulation`:

```sh
YOUKNOW_WALLET_VIEW=consent-pay pnpm --filter @youknow/wallet desktop --features simulation
```
