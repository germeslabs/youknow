# W18 · Package the wallet for macOS, Windows and Linux

Draft. The packages are built and tested without a signature. This is no evidence of release readiness.

**Ready for acceptance after** W06, W07, W08, W16, W17

**Downstream work** W19

## Outcome

Provide self-contained candidate builds for all three operating systems. An owner can install, register a client and read rounds on a clean machine.

**Primary paths** `wallet/desktop/`, `wallet/package.json`, `.github/workflows/`, `wallet/README.md`

## Scope

Package the Tauri 2 Rust host, React UI, two separate TypeScript entry points (stdio MCP and Wallet Service), their pinned Node 26 runtime and the verified CDP CLI artifact. Include and test the service's SQLite runtime and migrations. Only the native host starts the managed service and CDP children. Record the supported OS, CPU, runtime and client versions chosen in W01. Build a release candidate for each declared target. Keep store publication, distribution and live payments outside this task.

## Packaging and verification

- Pin each dependency and its expected provenance. Resolve installed binaries from the trusted package location. Verify that the app does not depend on a global Node, pnpm, shell setup, developer checkout or runtime download. Reject a missing or substituted CDP binary while retaining public reads.
- For macOS, verify the signed application identity, entitlements and Keychain continuity. For Windows, verify executable trust, path quoting and the correct user context. For Linux, verify the actual package dependencies, desktop integration and supported Secret Service session. Document the chosen signing and distribution mechanism for each target.
- Test an upgrade while a profile is disabled or a purchase has an uncertain outcome. Preserve both safeguards. Verify migration before using the existing store. Cleanly shut down child processes and remove only managed registrations on uninstall. Explain the separate local deletion operation before removing access to the app.
- Run build and smoke jobs without exposing signing credentials to untrusted PRs. Capture artifact identifiers, versions, checksums and the tested permission mode. Missing signing infrastructure is a recorded blocker, never evidence of release readiness.

## What is implemented

`pnpm --filter @youknow/wallet desktop:package --version 1.2.3` builds the installer of the system it runs on, with one JSON
file that has its version, commit, SHA-256 and the versions of Node and the Coinbase CLI. The code is in
`wallet/desktop/packaging/`. The workflow `wallet-package.yml` builds two versions on each system, installs the first one on
the clean machine, puts the second over it, tries it and removes it. The tests are in `wallet/tests/package/`.

| System | Installer | Place | Signature today |
| --- | --- | --- | --- |
| Ubuntu 24.04, x64 | `.deb` | `/usr/bin`, `/usr/lib/YouKnow Wallet` | None |
| macOS 14 or later, Apple silicon and Intel | `.dmg` for each | `/Applications/YouKnow Wallet.app` | Ad-hoc, no identity |
| Windows 11, x64 | NSIS `.exe` for all users | `C:\Program Files\YouKnow Wallet` | None |

### Contents

| File | From | Started by |
| --- | --- | --- |
| `youknow-wallet` | `desktop/src-tauri` | The owner |
| `youknow-wallet-agent` | `desktop/crates/agent` | Codex and Claude Code. **W17 registers this path** |
| `runtime/node` | nodejs.org, the hash is in `packaging/node.json` | The two programs above |
| `runtime/agent.js`, `runtime/service.js` | `tsdown`, without source maps | Node |
| `runtime/cdp-cli/` | The locked npm package, only the files that `cdp mcp` loads | The app, W09 |

- **An agent client starts one program without options.** `youknow-wallet-agent` finds Node and the script next to itself and
  gives them only `HOME`, `USERPROFILE` and `SystemRoot`. So `NODE_OPTIONS`, a proxy, extra certificates or another Node on the
  `PATH` have no effect. Node also gets `--permission`: the server can use the network and read `runtime/`, and it cannot
  write a file or start a program. The installed server has no switch for another market or a test.
- **Node comes from nodejs.org** and is compared with the hash in `node.json`. Update it from `SHASUMS256.txt` of the new
  version. The signature of that list was not checked. Windows keeps the signature of its makers. On macOS theirs allows a
  debugger and foreign libraries, so our copy is signed again with the hardened runtime and only `allow-jit`. A test fails
  when any program of the bundle has more. Until there is a Developer ID this signature is ad-hoc and proves no origin.
- **The folders belong to the system** on Linux and Windows, so installing needs an administrator and a program of the user
  cannot exchange files. On macOS the owner of the app can change it, until it is signed.
- **No download while installing or running.** Windows 11 has WebView2. On Linux apt brings the libraries that Ubuntu may not
  have, such as `libatomic1` for Node.

### Update and removal

There is no automatic update. The owner installs the new version over the old one. An installer never touches `~/.youknow`,
so the installation, the profile and the journal stay, and the registered path does not change. Windows ends the app and the
agent servers first, because it cannot replace a running program. On Linux and macOS the old ones go on until they are
restarted: quit the app before an update. The Windows installer refuses an older version, the others do not.

**An update keeps a payment without an answer and a disconnected wallet.** The package test writes both into the real journal
and profile record of the installed app, with the storage code of the wallet and made-up values. The rows and the answers to
an agent stay the same, and the journal gives out no second payment, after:

- a normal update with the app and an agent open;
- a damaged installer, which also leaves the old app working;
- an update killed while it replaces the files. Installing again repairs the app. On Linux apt first asks for
  `sudo dpkg --configure -a`.
- removing the app and installing it again.

Both versions in this test have the same database schema, so it proves nothing about a migration.

**Removing the app does not remove credentials or the entries in the agent clients.** Installers run as another user or without
access to the keychain, so they must not try. The owner first disconnects the wallet in the window (W16). The Windows
uninstaller says so before it goes on. Debian packages and macOS cannot ask.

### What a signed release needs

| | Missing | Not verified without it |
| --- | --- | --- |
| macOS | Developer ID, notarization, a provisioning profile with `keychain-access-groups` | Opening a downloaded app without a warning, the release keychain of W06 and its continuity over an update, the check of the peer |
| Windows | A code signing certificate | The publisher in SmartScreen and in the prompt for the administrator, the signature check of a peer |
| Linux | A signing key of a package source | Origin of the file. Compare the SHA-256 |

Only `youknow-wallet` may get the entitlement `keychain-access-groups`: another program can start our Node with its own script. Tauri signs every program in `Contents/MacOS` with the
same entitlements, so a signed build has to sign `youknow-wallet-agent` separately, without them. The Node in `Resources` is signed by our own script.

The signed builds need their own workflow that never runs for a pull request. This one has no secret.

### Open

- The owner check of W08 needs its polkit file in the Linux package. `tests/config/packaging.test.ts` fails until it is added
  together with that crate. The same test compares the version of the Coinbase CLI with W09.
- The records in the update test are written by the test. No wallet was connected and nothing was paid, because signing is
  closed. An update with a new schema has to be tested when there is one.
- Both clients have to be registered from the window. That waits for W17 in the app.
- `windows-2025` and the macOS runners are not the systems of an owner. Nobody has opened the window on a real Windows 11 or Mac.
- The licenses of the npm and Rust libraries inside the programs are not collected yet. Do it before a public release.

## Acceptance tests

- [ ] All three target families produce installable test artifacts. On each clean OS, launch the desktop UI, register both clients, read a round and restart.
- [ ] A controlled upgrade preserves the address, Keychain or equivalent access restrictions and payment reservations. A failed update cannot enable signing in a previously disabled profile.
- [ ] Inspect artifacts for bundled credentials, developer paths, fixtures and debug settings. Confirm distinct processes, restricted service IPC and no private modules in the stdio or webview bundle. Verify clean removal and publish no release from this task. Supply the exact candidate identifiers to W19.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
