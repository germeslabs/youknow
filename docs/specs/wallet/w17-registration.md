# W17 · Register YouKnow in Codex and Claude Code

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W03, W04, W09

**Downstream work** W18

## Outcome

Register one installed local YouKnow server in Codex, Claude Code or both, without a plugin or terminal.

**Primary paths** `wallet/desktop/`, `wallet/src/config/`, `wallet/tests/registration/`

## Scope

Register only the agent-facing TypeScript stdio executable. The desktop Rust host owns startup of the separate TypeScript Wallet Service and private CDP children. Do not register either as an agent server. Verify that a clean client configuration cannot select the privileged entry point or inject runtime options.

Resolve each client's supported configuration format and installation scope on all three operating systems. Show the exact proposed change in the desktop wizard. Apply only with owner approval. Keep the installed executable path and non-secret profile ID as the only YouKnow launch inputs. W18 supplies the final bundles.

## Configuration transaction

1. Detect client availability and supported version without reading unrelated secrets into the UI. Test against fixture home directories and isolated client configurations. Never edit a contributor's actual client config in automated tests.
2. Distinguish an existing managed entry, an unmanaged name collision, another YouKnow connection and direct CDP access. Do not create duplicate entries. Preserve unrelated settings and permissions. Do not log or check in before/after files.
3. Guard against concurrent modifications between preview and write. Apply each approved change atomically. Re-read and verify the installed entry. Restore the original state on failure and surface partial success per client.
4. Exercise re-registration after an executable moves, profile replacement, update and removal. Remove only entries still owned by this installation. Removing the integration must leave the wallet profile intact.

## Implementation

The library is [`wallet/desktop/crates/registration`](../../../wallet/desktop/crates/registration/README.md). Its README
has the places of the settings, the supported versions and the rules for conflicts. `ClientSettings` is what the page
"Agents" of the [desktop app](w04-desktop.md) needs. The app does not use it yet: it has to know the path of the installed
server and of its private programs first.

The entry is `youknow` in the user scope of each client. It starts the installed executable with `--profile <value>`,
where the app gives the value. What stops a registration: an entry with this name that we did not write, or another
connection to YouKnow. Direct access to a Coinbase wallet does not stop it, but only public reads may stay on. The
wallet service and the other private programs of the app cannot be registered.

In Claude Code the entry also has `alwaysLoad`, so a session waits up to 5 seconds for a slow server. Repeating setup
offers to add it to older managed entries after consent. An explicit `false` stays. Codex has no safe
setting for one server, and a short `codex exec` can begin without our tools. The README of the crate has the measurements
and the option for one run.

The app keeps a list of what it registered. When the wallet is deleted, the service sends `remove_bindings`, and the entries
of that profile leave both clients. The answer is `delete_pending` until none of them is left.

The owner can also disconnect one client on the page "Agents". It shows the entry and the file, and removes the entry after
consent. The other client, foreign entries, comments and the wallet stay. It works too when the client could not be connected
now, for example after the program moved. An entry that somebody changed is not removed, and the page says so.

## Acceptance tests

- [ ] Use a fixture executable at the expected installation path. Each selected client discovers a single local YouKnow server and can read rounds. Repeating setup is idempotent and a failed edit restores the original configuration.
- [ ] Detect conflicting direct CDP access for the same buyer. Explain the conflict, preserve existing settings and keep only public reads enabled until isolation is established.
- [ ] Cover absent clients, malformed configuration, non-ASCII paths, spaces, insufficient permissions and a concurrent user edit. A client that cannot be updated keeps its previous settings.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
