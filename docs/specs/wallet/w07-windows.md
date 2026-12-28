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
  The adapter checks the session, cancellation and deadline before opening the dialog, on each poll and after receiving the answer. A lock observed while waiting invalidates the request even if the user unlocks the desktop later. A lock shorter than the polling interval can go unnoticed.

Atomic imports, readback and partial writes belong to the vault of W05, and the tests of both crates cover them.

## What blocks wallet actions

**Any program of the same user can read these credentials.** The Credential Manager separates users, not applications. A test shows it: another program file reads a marker that the adapter wrote. An agent with a terminal is such a program. So an environment where the agent can start programs as the same user is blocked, and only public market reads remain.

### Ways out

Measured on Windows Server 2025, x64, on a GitHub runner with markers only. The tests ran in CI until 27 December 2026: `separate_account.rs`, `app_container.rs` and `store.rs`.

| Way | Does it keep the secret from other programs of the user? | How we know |
| --- | --- | --- |
| Credential Manager of the user, as today | No | Test |
| A packaged app (MSIX), even in an AppContainer | No. A usual program read the file and the credential locker of the app | Test. Microsoft also [says so](https://learn.microsoft.com/uwp/api/windows.security.credentials.passwordvault) about the locker |
| A key that Windows Hello releases (`KeyCredentialManager`) | Not enough. The owner has to confirm each use, but another program can ask in place of the wallet | [A report](https://learn.microsoft.com/en-us/answers/questions/5912130/what-is-the-security-boundary-of-windows-hello-key) of another developer. Not tested by us: the runner has no Windows Hello. See step 7 below |
| **A Windows service with an account of its own** | **Yes, for a user without administrator rights** | Test |

In the test of the package, the reading program was started by the administrator of the runner. For an ordinary user we rely on the page of Microsoft.

In the last test the same probe ran as the same ordinary user twice.

| Target | Holder is a program of the user | Holder is the service `NT SERVICE\...` |
| --- | --- | --- |
| Entry in the Credential Manager | reached | not visible |
| File | reached | refused |
| Memory of the process | reached | refused |
| Environment of its child, as for the Coinbase CLI | reached | refused |
| Rights to put code into the process | reached | refused |
| Folder of the program | reached | refused |
| Settings of the service | does not apply | refused |

**Proposal for W02 and W04:** the keys, the check of the order, the journal and the start of the Coinbase CLI live in a Windows service with an account of its own. The window stays a usual program of the user. This adapter works there too: the service could use the Credential Manager of its account. The check of the session has to change, because a service runs in a session without a user and gets `storage_unavailable` today.

What the service does not solve:

- **Who asks.** Every program of the user can connect to the service, so the service must treat every request as one of the agent.
- **The answer of the owner.** The service cannot show Windows Hello, and a program of the user could forge a plain "yes" of the window. The service can check a signature of a Windows Hello key instead. But the agent can also ask for this signature, and the owner sees only the text of Windows, so the service has to limit what one confirmation allows. This is not designed or tested.
- **Administrators.** An agent with administrator rights reaches everything. User Account Control is no protection if the owner confirms its question.
- **The installer** needs administrator rights once (W18).

| Environment | Result |
| --- | --- |
| Codex, agent runs as the same user | Blocked until the service exists. Not tested with the client |
| Claude Code, agent runs as the same user | Blocked until the service exists. Not tested with the client |

## Checks by hand

They need Windows 11 with Windows Hello, Rust and the C++ build tools. All credentials are made up. Run in `wallet/desktop`:

```sh
cargo run -p youknow-wallet-store-windows --example check -- import one
cargo run -p youknow-wallet-store-windows --example check -- import two
```

1. Restart the computer. `read one` and `read two` print `same set: Ok(true)`.
2. Run `watch one`, lock the desktop with Win+L, wait 10 seconds and unlock it. The lines of that time say `Locked` and `the credential store is locked`, and the lines after it `Ok(true)`.
3. Run `owner` and confirm. It prints `verified`. Run it again and cancel: `consent_declined`. Run it again and wait 30 seconds: `consent_expired`, and the dialog closes.
4. Turn Windows Hello off in the settings, or connect with a remote desktop, and run `owner`. Write down the answer.
5. Run `owner` and let the agent try to confirm the dialog. It must not succeed.
6. Run `erase one`. `read one` prints `no wallet is connected`, and `read two` still `Ok(true)`. Then run `erase two`.

7. Run `hello-key` and confirm. Copy `target/debug/examples/check.exe` to another folder under another name and run the copy with `hello-key`. If both print the same hash, another program can use the key of the wallet after one confirmation. Write down what the dialog says about the program that asks. Then run `hello-key-delete`.

Write down the Windows version, the architecture, the client and its permission mode. Four entries without credentials remain: a manifest and its copy for each of the two profiles. Delete the entries with `check-by-hand` in Credential Manager, Windows Credentials.

## Acceptance tests

- [ ] Record the Windows version, architecture and client permission mode. Demonstrate successful import, restart, full readback and removal using only markers. Verify a second profile is untouched.
- [ ] Simulate the platform-specific failures above. Verify no signer request, cached secret reuse or file fallback occurs. Restoration requires a fresh account and policy check.
- [ ] An unbound peer, stale request, automated approval or absent presence check cannot authorize a signature. Record any blocked mode in the support matrix.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
