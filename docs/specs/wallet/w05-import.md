# W05 · Import and store buyer credentials atomically

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W04

**Downstream work** W06, W07, W08, W09

## Outcome

Let the owner connect an existing CDP buyer project without putting secrets in chat, web content or client configuration.

**Primary paths** `wallet/desktop/crates/import/`, then `wallet/desktop/src-tauri/` for the connection to the window

## Scope

Keep credential bytes and paths inside the native import flow. Only the Rust host can read the resulting secrets for an authorized CDP child. Expose a staged profile identifier and safe state to the TypeScript Wallet Service. Test staging with a simulated W09 address selection. In integration W09 completes the binding and W10 controls spending eligibility.

Use the Tauri Rust host for the native file picker, parser and OS store for the Secret API Key JSON plus Wallet Secret or one strictly defined buyer file with three fields. Store the complete set through an explicit OS store adapter restricted to the app. Separate installations, roles, networks and profiles. Stage imports until an address is confirmed.

## Import transaction

The native picker accepts a Secret API Key JSON and Wallet Secret from the same buyer project, or an explicitly supported buyer file with exactly `CDP_KEY_ID`, `CDP_KEY_SECRET` and `CDP_WALLET_SECRET`. Specify the native export field mapping and size limits in tests. Never evaluate a shell file. Reject ambiguous encodings, duplicate fields, unknown roles and unexpected input. Keep file paths and bytes outside UI events and configuration.

Probe the store, stage all values under a fresh generation, read back and verify completeness, then activate only after W09 confirms the buyer. A failed replacement must not corrupt the previous generation. Quarantine partial writes until cleanup succeeds. Simulate interruption at every boundary. Report a blocked store without attempting a fallback. This ticket uses a fake store and defines a conformance suite for the three OS adapters.

## What the crate does

`wallet/desktop/crates/import/` reads the selected files, stores the set and answers the native host. It has no window, no network and no adapter for a real store.

### Accepted input

A file has at most 8 KiB of UTF-8 without a byte order mark or a zero byte. The names and key shapes are those that `@coinbase/cdp-cli` 2.0.182 reads. We have not compared them with a file downloaded from the Portal.

| File | Content |
| --- | --- |
| Secret API Key | A JSON object with two strings: `id` or `name`, and `privateKey` or `secret`. Both names of one field together count as a duplicate |
| Wallet Secret | One line of base64, with at most one line break after it |
| Buyer file | `CDP_KEY_ID`, `CDP_KEY_SECRET` and `CDP_WALLET_SECRET`, each once, as `NAME=value` on its own line. Empty lines are allowed. Quotes, spaces, comments and `export` are refused |

| Value | Shape |
| --- | --- |
| Key ID | A UUID, or `organizations/{uuid}/apiKeys/{uuid}` |
| Key secret | Base64 of 64 bytes, an Ed25519 seed and its public key, or a P-256 key as SEC1 PEM. PEM has several lines, so it fits only into the JSON file |
| Wallet Secret | Base64 of a P-256 key as PKCS#8 |

The two halves of a key have to match, which finds most damaged copies. An Ethereum private key, a recovery phrase and credentials in each other's place get their own messages. A file does not say which project a credential belongs to or what an API key may do. W09 has to refuse a mismatched project, and W10 a key whose rights are too wide.

### Generations

Every import has a new generation number, which is never used twice in a profile. The names in the store include the role, the network, the installation, the profile and the generation. A manifest next to them holds the last number, the active generation with its address, the staged one and those to delete. Each value has a checksum over its name and content.

1. `stage` writes the generation into the manifest, then the three parts, reads all of them back and marks the set as complete. An error rolls it back.
2. `with_api_key` lends the key without the Wallet Secret, so that the owner can choose an address. Signing with a staged set is refused.
3. `commit` checks the set again and makes it active together with the address by one write of the manifest. Then it deletes the old set.
4. `discard_staged` drops an import that was cancelled or refused. The active set stays.
5. `reopen` finishes what was interrupted and checks the active set. It runs after a start and after an unlock.
6. `erase` turns the profile off, deletes every part and checks that they are gone. Until then the answer is `delete_pending`, also after a restart. Deleting the only staged set, and what is left of a failed first import, work the same way. The manifest with the last number stays, and W16 decides when it goes.

All of it runs in the Rust host. The TypeScript Wallet Service gets only the generation number, the state (`Status`) and the code of an error, never a credential. The two methods that lend credentials are for the code in the host that starts the CDP child. Lending ends when the child has them, so a child that hangs does not block a disconnect.

Every use reads the store again. A locked store is `wallet_locked`. Refused access, a store that does not work and a missing or damaged part are `storage_unavailable`, and a new import repairs a damaged part. The manifest has a copy, which is written before each change and used when the manifest is missing or damaged. `reopen` then restores both. If both are damaged, nothing is replaced, because they may name credentials that still exist. The owner can then only delete the entries in the credential store of the system.

### In the native host

`StoredCredentials` in `native.rs` implements `Credentials` of `wallet/desktop/crates/host/`. The app still starts with `NoCredentials`. The branch that puts all parts together creates it in `Desk::new` with the store of the system and `SystemDialogs`.

| Request of the service | What happens |
| --- | --- |
| `credential_state` | `reopen`, then the active and the staged generation, and whether the active set is damaged |
| `import_credentials` | Checks that the store can be used, asks for the files, then `stage` |
| `commit_credentials` | `commit` with the address |
| `erase_credentials` | Deletes this one generation. That of the active set also deletes a staged one |

The owner chooses the API key file first. If it is JSON, a second window asks for the Wallet Secret file. Otherwise it has to be the buyer file. Both are windows of the system, opened from Rust, and the page has no command for them. Files that were chosen before a deletion are not saved after it. A second import during the first one is `operation_in_progress`, and a closed window is `cancelled`.

A wrong file is `invalid_request` for the service. The exact reason goes to the owner in a message of the system, and so does the warning about the copies of the files after an import. Neither text has a path.

The code that starts the Coinbase CLI gets a clone of `StoredCredentials` and borrows the credentials with `with_api_key` or `with_buyer_secrets`. Work with the store runs one at a time and outside the threads of the channel.

If a part of the active set is missing or damaged while the store works, `credential_state` still names the set and its address and says `isDamaged`. The service can then offer a new import, which replaces the set, or its deletion. A store that does not work is `storage_unavailable`, because it says nothing about the set. The same goes for a manifest whose copy is damaged too.

### A build that takes made-up keys

The app for users keeps the import closed, so nobody could see what happens to a key inside the running app. The Cargo
feature `markers` opens the import for `wallet/tests/markers/` and nothing else:

- It does not start without `YOUKNOW_WALLET_MARKERS`, the folder of the test, and takes files only from there.
- Its window says "TEST BUILD FOR MADE-UP KEYS". It has another name and identifier, and no installer is made of it.
- `desktop:package` refuses an app with a feature for tests, and the test of the installed packages looks for the same words.
- The import, the store, the service, the page and the start of the CLI are those of the app. The test replaces the file
  window of the system and the Coinbase CLI, and on macOS the keychain: an unsigned app has none of its own.

What it found is in [W19](w19-acceptance.md#made-up-keys-in-the-running-app).

### For W06, W07 and W08

An adapter implements `SecretItems`: `probe`, `put`, `get` and `delete` for named values of up to 2,000 bytes. A write replaces a value as a whole, and "no such value" is an answer only of a store that works. With the feature `testing`, `check_adapter` checks a working store and `check_blocked_adapter` one that is locked or refuses access.

## Acceptance tests

- [ ] Validate the entire input as data. Reject duplicate keys, extra fields, wrong roles, incomplete sets and mismatched projects where verifiable. Never request an EVM key, seed or admin credential.
- [ ] Verify full readback, roll back partial writes and block incomplete profiles. Cover locked, missing, corrupt and denied stores, including a lock between approval and signing. Return `wallet_locked` or `storage_unavailable` without fallback to files, cached data or parent environment.
- [ ] Use synthetic markers to check the webview, IPC, diagnostics and settings. Keep original files untouched and warn about downloads, backups and agent-readable copies.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
