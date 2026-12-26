# W06 · Protect the buyer profile on macOS

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W02, W05

**Downstream work** W12, W18

## Outcome

Support the buyer workflow on macOS in the first release. Provide a Tauri Rust adapter for the common store and presence contracts.

**Primary paths** `wallet/desktop/crates/store-macos/`, with its tests, then `wallet/desktop/src-tauri/` for the connection to the service

## Scope

Use Keychain Services for the selected user. Constrain access to the intended application identity. Verify the IPC peer through a native mechanism approved in W02. Evaluate LocalAuthentication for fresh owner presence. Bind approval to the immutable operation, not to a previously unlocked session. Document behavior on machines without Touch ID.

## Integration steps

1. Implement the W05 store contract for macOS with explicit backend selection. Separate installation, role, network, profile generation and pinned address. Handle a lock before an operation and a lock after the consent window opens.
2. Apply W02's peer and owner-presence checks in the Rust host. Verify the packaged TypeScript Wallet Service peer separately from the agent-launched stdio peer. Return only typed state to the service. Never expose a generic secret reader. Bind any positive result to the exact action, generation and lifetime. Reject stale decisions on reconnect.
3. Run the conformance suite on macOS using fixtures. Cover Keychain denied or locked, missing app entitlement, cancelled prompt, changed application identity after upgrade and unavailable biometrics. Keep the provider simulated until W09 and W12 are available. Recheck the final packaged identity in W18–W19.

If the same user can reach credentials or approve with agent automation, mark that environment blocked. Keep public reads operational and explain the missing protection. Do not add a plaintext fallback or silently weaken the policy.

## What the crate does

`wallet/desktop/crates/store-macos/` has three parts. None of them is connected to the service, and none allows a signature: that needs the isolation results of W02 and the consent of W12. On other systems the crate is empty.

### Keychain

`Keychain::data_protection` implements the store of W05. An item belongs to the access group of the signed app, which macOS checks at every access. The items stay on this computer, are not in iCloud and can be read only while the user has it unlocked. There is no other keychain and no file to fall back to.

| macOS says | Answer |
| --- | --- |
| No prompt allowed while the keychain is locked | `Locked`, then `wallet_locked` |
| No entitlement, wrong program, refused or cancelled | `Denied`, then `storage_unavailable` |
| Anything else | `Unavailable`, then `storage_unavailable` |

A locked keychain can answer "no such item". So the first use creates an item without a secret, `markets.youknow.wallet/ready`, and a value counts as missing only when this item can be read. W16 has to delete it together with the last manifest.

The older keychain in a file asks the user whether another program may read an item, and one click would give the credentials away. It exists only with the feature `testing`.

### Owner presence

`OwnerCheck` shows the prompt of LocalAuthentication for one operation: request, profile generation and the SHA-256 of what will be signed. Each check has a new context, so neither an unlocked session nor an earlier check counts. The answer can be used once, for the same operation and until its deadline. A Mac without Touch ID asks for the password of the account. When macOS cannot ask, the answer is `isolation_unverified`.

Somebody who knows the password and can control the keyboard passes this check. Whether an agent can do that belongs to W02.

### The program at the other end

`verify_peer` takes the audit token of a Unix socket and checks the code signature of that very process: the team, the identifier and a Developer ID certificate of Apple. A process id alone could belong to another program a moment later.

The signature of Node or of an agent client says nothing about the script or the request inside. So it can identify a packaged program of ours, but it cannot make the server that an agent starts trusted.

### What the signed app needs (W18)

- A Developer ID certificate, the hardened runtime and no `get-task-allow`.
- The entitlement `keychain-access-groups` with `TEAM.markets.youknow.wallet` and a provisioning profile that allows it. macOS does not start an app that claims the group without one.
- The same team and group in every update. With another team the old items are not readable, and the owner imports again.

## Checks by hand

CI has no signed app and nobody at the computer. A person has to do this on a Mac, with made-up credentials only.

1. Note `sw_vers`, `uname -m` and the permission mode of the agent client.
2. In `wallet/desktop` run `cargo test -p youknow-wallet-store-macos --test presence -- --ignored --nocapture --test-threads=1 by_hand`. It shows two prompts. Press Cancel in the one that asks for it, and confirm the other with Touch ID.
3. Repeat step 2 with Touch ID switched off, or on a Mac without it. The prompt has to ask for the password.
4. With the signed app of W18: import, quit and open it again, read the set, remove it. A second profile has to stay as it was.
5. With the same app: lock the screen while the consent window is open, wait a minute and look at the answer over SSH. It has to be `wallet_locked`. Whether macOS locks the data protection keychain together with the screen is not checked yet.
6. Install an update that is signed by the same team and read the set. Then try one that is signed by another team: it has to be refused.
7. Let an agent client try to confirm a prompt. If it can, this mode is blocked in the support matrix of W02.

## Acceptance tests

- [ ] Record the macOS version, architecture and client permission mode. Demonstrate successful import, restart, full readback and removal using only markers. Verify a second profile is untouched.
- [ ] Simulate the platform-specific failures above. Verify no signer request, cached secret reuse or file fallback occurs. Restoration requires a fresh account and policy check.
- [ ] An unbound peer, stale request, automated approval or absent presence check cannot authorize a signature. Record any blocked mode in the support matrix.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
