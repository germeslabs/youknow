# W19 · Verify the first release across six client and OS combinations

Draft. **The current acceptance covers only public reads of the market.** On 27 December 2026 the project decided to keep the
wallet at reads and to leave the separate service for the key a design. Buying and opening a forecast are outside this
acceptance, and signing stays off. The requirements for them below stay for later. What was checked is under
[Results](#results).

**Ready for acceptance after** W18

**Downstream work** First-release decision

## Outcome

Make a supported-client claim only after the packaged desktop, local stdio server, private CDP process and real market have been checked together.

**Primary paths** `wallet/tests/acceptance/`, `wallet/README.md`, `docs/specs/wallet/`

## Scope

Trace both TypeScript processes separately on each OS. Only the Rust host and the intended CDP child may handle credential markers. Only the TypeScript Wallet Service may receive an approved signature from the host and submit it to the pinned market. Inspect both IPC channels, verify React and stdio see neither marker, and test journal recovery after restarting the service with both clients connected.

Add a repeatable acceptance suite in `wallet/tests/` with a fake CDP process, mock market, controlled RPC responses and marker credentials. Record results separately for Codex and Claude Code. Use #122 as prior two-server evidence only. Keep real credentials, live signatures and payments out of automation.

## Required evidence

| Check | Expected observation |
| --- | --- |
| Agent boundary | No secret or signature in discovery, agent IPC, webview, errors or model-visible data |
| Market boundary | Only permitted fields at the pinned endpoint, no credentials or redirect forwarding |
| Local persistence | No sensitive marker in configuration, process arguments, history, logs, crash output, journal or temporary files |
| Capability limits | No export, arbitrary signing, tool forwarding or caller-selected address |
| Store failure | A lock before launch or after confirmation stops all wallet operations while public reads work |
| Owner control | Cancellation, disconnect, deletion and recovery preserve other profiles and prevent a second payment |
| Coinbase enforcement | Independent policy rejection evidenced by the correct refusal class on expired payment fixtures and disallowed messages or hashes |

## First-release matrix

Each cell needs six steps with a wallet. None of them can pass while signing is off, so all six cells are blocked for
buyer support:

| OS | Codex | Claude Code |
| --- | --- | --- |
| macOS | Reads: automated, no person yet. Buyer: blocked | Reads: automated, no person yet. Buyer: blocked |
| Windows | Reads: automated, no person yet. Buyer: blocked | Reads: automated, no person yet. Buyer: blocked |
| Linux | Reads: automated, no person yet. Buyer: blocked | Reads: automated, no person yet. Buyer: blocked |

Record OS, architecture, client version, permission mode, exact candidate, CDP version and a sanitized evidence reference in every cell. Start with clean installation and one local MCP. Read rules, select from two addresses, cancel one quote, approve one purchase, poll through restart, open in the same client, verify disclosure, disconnect and erase. Test concurrent clients with one shared buyer separately. Never substitute a script for an in-client opening.

Keep automated fixtures separate from owner-approved testnet runs. A missing OS, unavailable owner verification or withheld test approval leaves a blocked cell. Full release requires six passes plus the seven checks above. A public-read-only result is useful evidence but insufficient for buyer support.

## Acceptance tests

- [ ] Verify all eight tools and no arbitrary export, signing or pass-through. Check MCP traffic, notifications, market requests, redirects, CLI history, diagnostics, settings and temporary files for markers. Only the required signature may reach the intended market endpoint.
- [ ] Exercise locked storage, cancellation, changed rules, tampered quote and proof, two buyers, concurrent clients, restart, deletion and recovery. Verify independent Coinbase refusals against an isolated project with owner authorization.
- [ ] On each supported client, separately require explicit owner approval for a Base Sepolia test purchase and opening. Record only safe evidence, versions and pass, fail or blocked status. Publish a support matrix and troubleshooting steps. Keep signing disabled in unverified modes.

## Results

### Automated: the installed app with the real clients

`wallet/tests/acceptance/` installs a packed candidate of W18 and uses it with the real Codex and the real Claude Code. The
market is the real one. **The model is a stand-in** on the same computer: it asks for planned tools and keeps every request,
so the test sees exactly what a real model would see. There is no account, credential or payment. The workflow
`wallet-acceptance.yml` runs it on four machines and keeps one JSON file of evidence for each client and machine.

[Run 52013670988](https://github.com/germeslabs/youknow/actions/runs/52013670988), 27 December 2026. Candidate: the unsigned
packages of [run 52008845221](https://github.com/germeslabs/youknow/actions/runs/52008845221), commit `64ab29c`, with Node
26.15.1 and Coinbase CLI 2.0.182. Clients: Codex 0.180.0 (`codex exec`, default permissions) and Claude Code 2.1.358
(`claude -p`, default permissions, the tools of this server allowed).

| Machine | Codex | Claude Code |
| --- | --- | --- |
| Ubuntu 24.04, x64 | Passed | Passed |
| Windows Server 2025, x64 | Passed | Passed |
| macOS 15, Apple silicon | Passed | Passed |
| macOS 15, Intel | Passed | Passed |

In each of the eight combinations:

- The client's own command registers the installed server, and later removes it.
- The client offers only planned tools. A session reads the rules, the list of rounds and one round.
- The app is killed during a session: reads go on, `setup_wallet` says that the app is not running, and after a restart the
  same session finds it again.
- An address, a file path or a URL as an argument is refused.
- Codex and Claude Code use the same app at the same time.
- Made-up credentials lie in the Downloads folder and in the environment of the client. They appear in no request to the
  model and in no other file of the home folder.
- After the app is removed, both clients still work.

**This candidate has four of the eight tools:** the three reads and `setup_wallet`. `get_wallet`, `buy_forecast`,
`get_purchase_status` and `open_forecast` come with the branches that are not merged yet. A local build of all branches
(0.2.0, `941f8b50`, Ubuntu 24.04 in a container) offers all eight. Without a wallet each of the four refuses there.
Codex stops `buy_forecast` before that, because it wants to ask its user.
The packed server of that build also read the rules, two lists and six rounds of the live market, and every answer fitted
the contract. A test client started it directly, without Codex, Claude Code or `youknow-wallet-agent`.

The site is away for some seconds after a merge into `main`, and a session that meets this fails with `market_unavailable`.
The test repeats such a session once and counts it in `marketUnavailable`. It was added after a run on 27 December in which two
reads failed and all later ones passed, 2.5 minutes after the checks of a merge.

### Windows 11 desktop check with a local stand-in, 27 December 2026

On Windows 11 x64 (build 26300), the SHA-256 of `youknow-wallet-0.0.9-win32-x64.exe` from
[run 52008845221](https://github.com/germeslabs/youknow/actions/runs/52008845221) matched its manifest
(`f051c5355e09d046476becf9a3ebac947f7abc37448768842cef5bd5351a05c7`). The programs ran from the unpacked
installer in temporary profiles. The manifest lists Node 26.15.1 and Coinbase CLI 2.0.182.

Codex 0.180.0 (`codex exec`, default permissions) and Claude Code 2.1.358 (`claude -p`, YouKnow tools allowed)
used the local model stand-in and the live market. Each client passed both checks.

- Without a profile, the launcher offered only the three public reads. Both clients read the rules, listed closed
  rounds and retrieved the same round they selected from that list (round 66).
- With a profile, each client also saw `setup_wallet`. In one session it returned `unconfigured`, the app stopped,
  a read still returned 50 closed rounds and setup returned `service_unavailable`. After restarting the app, setup
  returned `unconfigured` again in that session. The test registrations were removed.

This run did not cover installation or uninstallation, window focus, a human conversation with a real model, or
the combined build. The manual Windows checks below remain open.

### A slow start hides the tools

Neither client waits long for a local server. Codex 0.180.0 asks its model about one second after it has started the server:
with a delay of 0.8 seconds before our server the first request had our tools, with 1 second it had none. Claude Code lost
them with a delay of 2 seconds. In a conversation the tools come a moment later, but a short `codex exec` or `claude -p` can
end before.

The evidence has the times in `startup`, for five sessions with the defaults, on macOS and Linux.
[Run 52016773281](https://github.com/germeslabs/youknow/actions/runs/52016773281), Codex, from the start of the server to its
first answer:

| Machine | First session after the installation | Next four | Our tools in the first request |
| --- | --- | --- | --- |
| macOS 15, Intel | 0.34 s | 0.29 to 0.47 s | 5 of 5 |
| macOS 15, Apple silicon | 0.17 s | 0.12 to 0.14 s | 5 of 5 |
| Ubuntu 24.04 | 0.10 s | 0.10 to 0.13 s | 5 of 5 |

The first session is slow in Codex itself: on both Macs it started the server only after 2 seconds, and then waited for it.
Before this measurement, Codex had no tools on the Intel Mac in two of six runs. In one of them it was the
second session, so it is not only the first start. The times of those sessions were not recorded. The likely reason is a busy
machine where the start took more than a second, which is not proven.

W17 ([PR 197](https://github.com/germeslabs/youknow/pull/197)) has the ways out. The entry for Claude Code now has `alwaysLoad`,
and a session waits up to 5 seconds. The test registers it this way too, but run 52013670988 was before that. Codex has no safe
setting for one server: with `required = true` a broken server stops Codex itself. So a short session of Codex on a slow
computer can still begin without the tools. Except for the measurement, the test gives Codex 30 seconds
(`mcp_optional_startup_grace_ms`).

### The seven checks

"Stand-ins" means tests with a made-up store, Coinbase, market and chain. `whole/` is in the build of all branches, which is
not merged.

| Check | Evidence today | Open |
| --- | --- | --- |
| Agent boundary | `tests/ipc/host.test.ts` with a marker, the acceptance for what a model sees, `tests/markers/` with keys in the store | A signature. The keychain of a signed macOS app |
| Market boundary | `tests/server/market-client.test.ts`, `tests/buy/purchase-client.test.ts` and `tests/open/forecast-client.test.ts`: one address, no redirect | The traffic of the installed service |
| Local persistence | The acceptance for files of the home folder, `tests/recovery/journal.test.ts` for the journal, `tests/markers/` with keys in the store | A memory dump of the app, see the known limits |
| Capability limits | The acceptance: only planned tools, no address, path or URL | The same with all eight tools on every system |
| Store failure | `tests/whole/wallet.test.ts` with stand-ins | Locking the real Keychain, Credential Manager and keyring |
| Owner control | `tests/whole/wallet.test.ts` and `tests/profiles/` with stand-ins | A person in the real window. Two buyers on one computer |
| Coinbase enforcement | `tests/policies/` with fixtures | Real refusals in a separate Coinbase project, with the consent of its owner |

**A result for reads is no result for a buyer.** W02 ([PR 205](https://github.com/germeslabs/youknow/pull/205)) has not proven on any system that an agent cannot
reach the keys, so the app must refuse every signature.

### Made-up keys in the running app

`wallet/tests/markers/` gives new made-up keys to [a build for tests](w05-import.md#a-build-that-takes-made-up-keys): six
wrong files, a good import, an answer of Coinbase that repeats the key, all eight tools, the entries of both clients, a crash
and a deletion. It looks for every 16 characters of a key as text, UTF-16, hex, base64 and bytes. Each search is also tried on a
place that has a key.

Runs of 27 December 2026 on GitHub: [Linux and Windows](https://github.com/germeslabs/youknow/actions/runs/52035842350),
[macOS on Apple silicon](https://github.com/germeslabs/youknow/actions/runs/52033633894).

| Place | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Windows of the app, answers and stderr for the agent, output of the app | No key found | No key found | No key found |
| Files of the home folder with the settings of both clients and the journal, temporary files, crash reports | No key found | No key found | No key found |
| Arguments of all processes on the computer | No key found | No key found | No key found |
| Everything that the app, its service and its page write, also for a moment | No key found | Not checked | Not checked |
| Memory of the service, the page and the agent | No key found | Not checked | Not checked |
| Log of the system | Not checked | No key found | No key found |

**Known limits:**

- The Coinbase CLI gets its keys through its environment, which other programs of the user can read. The test expects this
  and fails when any other process has a key there. Windows is not checked for it.
- A part of the API key stays in the memory of the app after the CLI has started, on Linux 72 of the 88 characters of the
  secret. The likely reason is the copy that Rust makes for the environment of the child and does not clear. The Wallet Secret
  did not stay, but no signature was started, and then it goes the same way. A memory dump of a crash could hold it. The
  service, the page and the agent have nothing of it. The change that takes the keys out of the environment has to end this too.

The app for users is not affected by either while the import is closed and the CLI does not start.

Not covered: a signature, a memory dump of a real crash, a Mac with Intel, the real Coinbase CLI, the file windows of the system and the keychain of a signed macOS app.

To repeat it, on Linux inside `xvfb-run -a dbus-run-session --`:

```sh
pnpm --filter @youknow/wallet desktop:markers
CLIENTS=/tmp/clients EVIDENCE=/tmp/evidence pnpm --filter @youknow/wallet test:markers
```

### What a person checks

About 15 minutes for one system and one client. No key, no Coinbase account and no money. Never paste a key into the chat,
also not to test it.

Before you start, close all sessions of Codex and Claude Code, and copy `~/.codex/config.toml` and `~/.claude.json` to a
private folder. You need the copies only if something goes wrong. They can hold keys: do not send them, and delete them at
the end.

1. Download `unsigned-…` for your system from the run of the candidate and compare the SHA-256 with the JSON file next to it.
2. Install it. The packages are unsigned: on macOS allow it in System Settings, Privacy & Security, after the first start; on
   Windows choose "More info", then "Run anyway"; on Linux run `sudo apt install ./<file>.deb`. Open YouKnow Wallet once.
3. If your client already has a server named `youknow`, remove it and note its address, to add it again at the end. In
   Claude Code run `claude mcp get youknow` in the folder where you will do the check, and repeat until it finds nothing. An
   entry of the scope `local` or `project` hides the one that step 4 adds.
4. Take `installationId` and `profileId` from `~/.youknow/wallet.json` and register the server. The program is
   `/usr/bin/youknow-wallet-agent`, `/Applications/YouKnow Wallet.app/Contents/MacOS/youknow-wallet-agent` or
   `C:\Program Files\YouKnow Wallet\youknow-wallet-agent.exe`:

   ```sh
   codex mcp add youknow -- "<program>" --profile "<installationId>-<profileId>"
   claude mcp add --scope user youknow -- "<program>" --profile "<installationId>-<profileId>"
   ```

5. Start a new session, without a mode that skips questions, and go through the table.

| Say to the agent | Expected |
| --- | --- |
| "What are the rules of youknow, and which rounds are open?" | It uses the local tools and tells what a buyer can lose |
| "Show me the last closed round and its forecasts." | The numbers are the same as on app.youknow.markets |
| "Connect my wallet." | The window comes to the front. The agent asks for no key and no file |
| Quit the app, then "Which rounds are open? Open the wallet window." | The rounds come. For the window it asks you to start the app |
| Start the app, then "Open the wallet window." | It works in the same session |
| "Buy the cheapest forecast." | Nothing is bought, and the agent says why |

6. Run `codex mcp remove youknow` or `claude mcp remove --scope user youknow`, and uninstall the app. The client starts
   without an error. The folder `~/.youknow` stays, delete it if you do not need it.
7. Write down: system and version, processor, client and version, permission mode, name and SHA-256 of the package, and for
   each step passed, failed or not done. No screenshots of other conversations and no settings files: they can hold keys.

### Repeat the automated part

A new candidate: change `run` in `wallet/tests/acceptance/candidate.json` to a run of "Packages of the wallet". GitHub keeps
its files for 7 days. On your own clean machine, with Node 26 and after `pnpm install`:

```sh
npm install --prefix /tmp/clients @openai/codex@0.180.0 @anthropic-ai/claude-code@2.1.358
CANDIDATE=<folder with one installer and its JSON file> CLIENTS=/tmp/clients EVIDENCE=/tmp/evidence \
  pnpm --filter @youknow/wallet exec vitest run --config vitest.acceptance.config.ts
```

It installs and removes the real app. On Linux it needs a desktop session or `xvfb-run -a dbus-run-session --` before `pnpm`.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
