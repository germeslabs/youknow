# W08 · Protect the buyer profile on Linux

Draft implementation specification. No feature or release evidence is included in this document.

**Ready for acceptance after** W02, W05

**Downstream work** W12, W18

## Outcome

Support the buyer workflow on Linux in the first release. Provide a Tauri Rust adapter for the common store and presence contracts.

**Primary paths** `wallet/desktop/crates/store-linux/`, then `wallet/desktop/src-tauri/` for the connection to the service

## Scope

Use Secret Service over D-Bus for the selected user. Require a protected collection in the selected desktop session. Validate the peer of the local channel and the session independently of the socket path. Document the supported distributions, desktops, secret services and presence mechanism. A UID check alone is insufficient.

## Integration steps

1. Implement the W05 store contract for Linux with explicit backend selection. Separate installation, role, network, profile generation and pinned address. Handle a lock before an operation and a lock after the consent window opens.
2. Apply W02's peer and owner-presence checks in the Rust host. Verify the packaged TypeScript Wallet Service peer separately from the agent-launched stdio peer. Return only typed state to the service. Never expose a generic secret reader. Bind any positive result to the exact action, generation and lifetime. Reject stale decisions on reconnect.
3. Run the conformance suite on Linux using fixtures. Cover missing session bus, absent service, locked or unprotected collection, lost D-Bus connection, different desktop session and lack of verified presence. Keep the provider simulated until W09 and W12 are available. Recheck the final packaged identity in W18–W19.

If the same user can reach credentials or approve with agent automation, mark that environment blocked. Keep public reads operational and explain the missing protection. Do not add a plaintext fallback or silently weaken the policy.

## What the crate does

`wallet/desktop/crates/store-linux/` has the store and the questions to the system. The app does not use it yet, and it does
not decide who may pay.

**Result so far: Linux stays reads-only.** The Secret Service gives an unlocked keyring to every program of the same user. A
test reads a stored Wallet Secret with `secret-tool`. Encryption, our item names and the owner's password do not change that.
Only a client whose sandbox cannot reach the session bus, the keyring files and our processes could be different, and W02
has to prove it for each client and mode. Until then `Readiness` has no value that allows a payment, so no code can return one.

### The store

`SecretServiceStore` implements `SecretItems` of W05. The names, the generations and the pinned address come from W05.

- It uses `/run/user/{uid}/bus` and ignores `DBUS_SESSION_BUS_ADDRESS`, because whoever starts the app sets its variables.
- The service has to be `/usr/bin/gnome-keyring-daemon` of the same user. Any other one is refused, KWallet and KeePassXC too.
- The default keyring has to be saved with a password. The Secret Service does not say so. GNOME Keyring writes a keyring with
  an empty password as plain text, so the adapter reads the first 16 bytes of its file.
- Every call connects again. Nothing is cached, no other store is tried, and a call ends after 10 seconds.
- The values are encrypted on the bus.

| State | Answer |
| --- | --- |
| The keyring is locked, also after an automatic login or right before a signature | `wallet_locked` |
| No session bus, no service, a service that hangs or stops, another service | `storage_unavailable` |
| No default keyring, or one without a password | `storage_unavailable` |
| Two items with one name | `storage_unavailable`, `delete` removes both |

The app never asks to unlock the keyring. The owner does it in "Passwords and Keys" or by logging in with the password. When
the owner removes the password of the keyring, GNOME Keyring saves it as plain text. The wallet then refuses to use it, also to
erase, so the owner has to set a password again or delete the items in "Passwords and Keys".

### The owner and the session

`Host` asks the system bus, where programs of the user cannot take the names of system services.

- `check_session` accepts only the graphical session that systemd has chosen for the user: local, in front and unlocked.
- `session_of` tells whether an agent process belongs to another session, such as SSH. GNOME starts programs outside of any
  session, so the usual answer is `Unknown`. It can refuse a peer but never prove one.
- `verify_owner` opens the password prompt of polkit. The action asks for the owner's own password every time. A yes without a
  prompt, from a rule of the administrator or an earlier answer, does not count. The result belongs to one request and one
  generation, is good for 30 seconds and is gone after one use. A lock of the screen during the prompt voids it.

The prompt cannot show a price or a seller, because polkit accepts such details only from the administrator. The window has to
show them, and W12 has to bind the exact request. The package has to install `polkit/markets.youknow.wallet.policy` into
`/usr/share/polkit-1/actions/` (W18). Without it every request is refused.

The TypeScript Wallet Service is a child process of the app and talks through its pipe (W01). Whether its files are the packaged
ones is a matter of W18.

### Support

| | Planned | Checked on 2026-12-27 |
| --- | --- | --- |
| System | Ubuntu 24.04, x64 | Yes, in a container without a desktop |
| Secret service | GNOME Keyring 46 | 46.1, real program with a bus of its own |
| Presence | polkit 124 with the prompt of the desktop | 124, real program with a prompt in the terminal |
| Session | GNOME on Wayland or X11, systemd-logind | No, only a stand-in of logind |
| Codex, Claude Code | Blocked until W02 | No |

KDE, other distributions, other places of the keyring program and ARM are not planned for the first release.

### Check on a real desktop

For a person with Ubuntu 24.04 and a separate test account that has no real passwords in its keyring. Use markers only.

1. Log in to GNOME with the password. Run `gdbus call --session -d org.freedesktop.secrets -o /org/freedesktop/secrets -m
   org.freedesktop.Secret.Service.ReadAlias default`. Expected: a path that ends with `collection/login`.
2. In `wallet/desktop` run `cargo test -p youknow-wallet-store-linux`. It uses its own bus and keyring.
3. Run `sudo install -m 644 crates/store-linux/polkit/markets.youknow.wallet.policy /usr/share/polkit-1/actions/`.
4. Run `cargo test -p youknow-wallet-store-linux --test desktop -- --ignored --nocapture --test-threads 1`. It writes markers
   into the login keyring, reads them back, removes them and then asks for the password. Enter it. All tests have to pass.
5. Run step 4 again and press Cancel in the prompt. Expected: `the_owner_confirms` fails with `Declined`.
6. Lock the keyring in "Passwords and Keys" and run step 4 again. Expected: `a_marker_survives` fails with `Locked`, and no
   window asks to unlock it.
7. Start step 4 over SSH while nobody is logged in to the desktop. Expected: both fail.
8. Remove the policy file. Write the versions of Ubuntu, GNOME and polkit and the results into the table above. Delete the two
   items with `desktop-check` in "Passwords and Keys": they are manifests without credentials.

## Acceptance tests

- [ ] Record the Linux version, architecture and client permission mode. Demonstrate successful import, restart, full readback and removal using only markers. Verify a second profile is untouched.
- [ ] Simulate the platform-specific failures above. Verify no signer request, cached secret reuse or file fallback occurs. Restoration requires a fresh account and policy check.
- [ ] An unbound peer, stale request, automated approval or absent presence check cannot authorize a signature. Record any blocked mode in the support matrix.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
