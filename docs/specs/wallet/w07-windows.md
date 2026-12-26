# W07 · Protect the buyer profile on Windows

Implementation specification. The adapter exists, but Windows is not supported yet: wallet actions stay off until W02 shows a protection against other programs of the same user.

**Ready for acceptance after** W02, W05

**Downstream work** W12, W18

## Outcome

Support the buyer workflow on Windows in the first release. Provide a Tauri Rust adapter for the common store and presence contracts.

**Primary path** `wallet/desktop/crates/store-windows/`, tests included

## Scope

Use Windows Credential Manager for the selected user. Check actual per-entry limits with synthetic material in the expected encoding. If staging multiple entries, make activation atomic. Scope named pipes to the intended session and verify the peer separately. Verify a fresh owner check such as Windows Hello in the supported client modes. A current-user credential alone does not prove isolation.

## Integration steps

1. Implement the W05 store contract for Windows with explicit backend selection. Separate installation, role, network, profile generation and pinned address. Handle a lock before an operation and a lock after the consent window opens.
2. Apply W02's peer and owner-presence checks in the Rust host. Verify the packaged TypeScript Wallet Service peer separately from the agent-launched stdio peer. Return only typed state to the service. Never expose a generic secret reader. Bind any positive result to the exact action, generation and lifetime. Reject stale decisions on reconnect.
3. Run the conformance suite on Windows using fixtures. Cover access denied, partial credential write, oversized input, wrong session, unrelated process under the same user and an unavailable presence mechanism. Keep the provider simulated until W09 and W12 are available. Recheck the final packaged identity in W18–W19.

If the same user can reach credentials or approve with agent automation, mark that environment blocked. Keep public reads operational and explain the missing protection. Do not add a plaintext fallback or silently weaken the policy.

## What the crate does

`youknow-wallet-store-windows` is empty on other systems. It has three parts.

| Part | What it does |
| --- | --- |
| `WindowsStore` | Implements `SecretItems` of W05 with generic credentials of the Credential Manager. They stay on this computer and are not copied to other computers of the user |
| `session` | Says whether the desktop is unlocked, and whether a process runs in the same Windows session |
| `owner` | Asks Windows Hello for the owner. The result fits one request, one generation of the profile and one deadline, and can be used once |

- **Lock.** The Credential Manager stays open while the desktop is locked. So the adapter asks Windows for the state of the session before every call. Locked or disconnected is `wallet_locked`. When Windows does not say, or in the session of the services, it is `storage_unavailable`.
- **Policy.** Before every call the adapter also checks that Windows can keep generic credentials after a sign-out. A policy that forbids it is an error, never an empty store.
- **Size.** A credential has at most 2560 bytes. The bytes are stored as they are, and a longer value is refused before the call.
- **Owner check.** It uses `RequestVerificationForWindowAsync`, which needs Windows 11. No Windows Hello, a policy against it or a busy device is `isolation_unverified`. There is no weaker way instead. A cancelled dialog or too many failed attempts is `consent_declined`.

Atomic imports, readback and partial writes belong to the vault of W05, and the tests of both crates cover them.

## What blocks wallet actions

**Any program of the same user can read these credentials.** The Credential Manager separates users, not applications. A test shows it: another program file reads a marker that the adapter wrote. An agent with a terminal is such a program. So an environment where the agent can start programs as the same user is blocked, and only public market reads remain.

Two other points for the decision of W02:

- Windows Hello can prove the owner, but it does not protect a credential that is readable without it. One way out is to encrypt the set with a key that Windows Hello releases. It is not designed or tested.
- The pipe of W04 is closed to other users. The program file of a peer has to be checked by its signature, and there is no signed build yet (W18). `is_same_session` finds a wrong session and nothing more.

| Environment | Result |
| --- | --- |
| Codex, agent runs as the same user | Blocked by the point above. Not tested with the client |
| Claude Code, agent runs as the same user | Blocked by the point above. Not tested with the client |

## Checks by hand

They need Windows 11 with Windows Hello, Rust and the C++ build tools. All credentials are made up. Run in `wallet/desktop`:

```sh
cargo run -p youknow-wallet-store-windows --example check -- import one
cargo run -p youknow-wallet-store-windows --example check -- import two
```

1. Restart the computer. `read one` and `read two` print `same set: Ok(true)`.
2. Run `watch one`, lock the desktop with Win+L, wait 10 seconds and unlock it. The lines of that time say `Locked` and `wallet_locked`, and the lines after it `Ok(true)`.
3. Run `owner` and confirm. It prints `verified`. Run it again and cancel: `consent_declined`. Run it again and wait 30 seconds: `consent_expired`, and the dialog closes.
4. Turn Windows Hello off in the settings, or connect with a remote desktop, and run `owner`. Write down the answer.
5. Run `owner` and let the agent try to confirm the dialog. It must not succeed.
6. Run `erase one`. `read one` prints `wallet_not_configured`, and `read two` still `Ok(true)`. Then run `erase two`.

Write down the Windows version, the architecture, the client and its permission mode. Two manifests without credentials remain. Delete the entries with `check-by-hand` in Credential Manager, Windows Credentials.

## Acceptance tests

- [ ] Record the Windows version, architecture and client permission mode. Demonstrate successful import, restart, full readback and removal using only markers. Verify a second profile is untouched.
- [ ] Simulate the platform-specific failures above. Verify no signer request, cached secret reuse or file fallback occurs. Restoration requires a fresh account and policy check.
- [ ] An unbound peer, stale request, automated approval or absent presence check cannot authorize a signature. Record any blocked mode in the support matrix.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
