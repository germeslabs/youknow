# W08 · Protect the buyer profile on Linux

The store and the owner check exist, and the app does not use them yet. The results are from a container and a CI machine, not
from a real desktop.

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
A separate system user does, see [below](#a-separate-system-user). The wallet is not built that way:
`Readiness` has no value that allows a payment.

### The store

`SecretServiceStore` implements `SecretItems` of W05. The names, the generations and the pinned address come from W05.

- It uses `/run/user/{uid}/bus` and ignores `DBUS_SESSION_BUS_ADDRESS`, because whoever starts the app sets its variables.
- The service has to be `/usr/bin/gnome-keyring-daemon` of the same user. Any other one is refused, KWallet and KeePassXC too.
  A program of the user can show its own file under that path, so the running file has to be the installed one. After an update
  of the package the old one goes on until the next login: it is accepted when its file is deleted and belongs to root.
- The default keyring has to be saved with a password. The Secret Service does not say so. GNOME Keyring writes a keyring with
  an empty password as plain text, so the adapter reads the first 16 bytes of its file.
- Every call connects again. Nothing is cached, no other store is tried, and a call ends after 10 seconds.
- The values are encrypted on the bus.

| State | Answer |
| --- | --- |
| The keyring is locked, also after an automatic login or right before a signature | `wallet_locked` |
| No session bus, no service, a service that hangs or stops, another service | `storage_unavailable` |
| No default keyring, or one without a password | `storage_unavailable` |
| The credentials lie in another keyring, because the owner has changed the default one | `storage_unavailable`, also for `delete` |
| Two items with one name | `storage_unavailable`, `delete` removes both |

The app looks for its items in every keyring, also in a locked one, so it never calls a wallet missing or deleted while its
credentials are in an old keyring. The owner makes that keyring the default again or deletes the items in "Passwords and Keys".

The app never asks to unlock the keyring. The owner does it in "Passwords and Keys" or by logging in with the password. When
the owner removes the password of the keyring, GNOME Keyring saves it as plain text. The wallet then refuses to use it, also to
erase, so the owner has to set a password again or delete the items in "Passwords and Keys".

### The owner and the session

`Host` asks the system bus, where programs of the user cannot take the names of system services.

- `check_session` accepts only the Wayland session that systemd has chosen for the user: local, in front and unlocked. X11
  is refused, because there every program of the user can read the password while the owner types it.
- `session_of` tells whether an agent process belongs to another session, such as SSH. GNOME starts programs outside of any
  session, so the usual answer is `Unknown`. It can refuse a peer but never prove one.
- `verify_owner` opens the password prompt of polkit. The action asks for the owner's own password every time. A yes without a
  prompt, from a rule of the administrator or an earlier answer, does not count. The result belongs to one request and one
  generation, is good for 30 seconds and is gone after one use. When the prompt ends, the same desktop session must still
  be in front and unlocked. A different session cannot finish the prompt even if it is unlocked.

The prompt cannot show a price or a seller, because polkit accepts such details only from the administrator. The window has to
show them, and W12 has to bind the exact request. The Linux package installs `polkit/markets.youknow.wallet.policy` into
`/usr/share/polkit-1/actions/`. Without it every request is refused.

The TypeScript Wallet Service is a child process of the app and talks through its pipe (W01). Whether its files are the packaged
ones is a matter of W18.

### A separate system user

Measured for W02 on 2026-12-27 with [a stand](../../../wallet/tests/isolation/linux/README.md) and made-up markers. **It keeps
the secret from an agent of the same user, but only if the secret never enters a program of that user.**

A keeper, the simulated wallet, runs as a system service with its own user. It has the secret in a folder of mode 0700, starts
the child of Coinbase itself and asks the owner through polkit. Programs of the desktop send an order and get a signature.

| What the agent tried as the owner's user | Result |
| --- | --- |
| Read the file, the folder, and the environment, memory and open files of the keeper | Refused |
| Attach a debugger to the keeper or send it a signal | Refused |
| Read the environment of the child while it signs | Refused |
| Take the D-Bus name of the keeper or listen on the system bus | Refused |
| Ask the keeper itself, as the wallet does | The owner sees the exact order. No signature without the password |
| Ask with a wrong password, without an answer, or right after an agreement | No signature |
| Show its own prompt and answer it without the password | It may show one, polkit refuses the answer |

Root, or for the D-Bus name the keeper, did all of the reads in the same run, so the refusals mean something.

**Handing the secret to the desktop app after a password is not enough.** The stand has this variant as well. The agent asks
instead of the app, the owner sees the same question and agrees, and the agent leaves with the secret. So a keyring behind
polkit is no solution.

**Decided on 2026-12-27: the wallet only reads the market.** Such a service is a design in
[PR 217](https://github.com/germeslabs/youknow/pull/217) and is not built, so signing stays off on Linux.

What it would mean for the design:

- The keeper has to check the order, run the policies, hold the journal and start the CDP child. An agent can speak in the
  place of any program of the user, so an order that only a user's program has checked is not checked. The TypeScript Wallet
  Service has to run under the system user too.
- The keeper owns the polkit action, so the prompt can show the price and the round. The prompt is then the approval, and a
  window of the user is only a display.
- The keeper has to check which system user calls and serve only the owner of the wallet. The one in the stand answers every
  user of the computer, and polkit then asks that user for their own password, not the owner's.
- The package has to add the user, the service, the D-Bus rule and the polkit action. That needs an administrator (W18).

What stays open, also with this design:

- **The password can be stolen, and with it the agent can agree itself.** Under X11 a program of the user read all keys that were
  typed while another one had grabbed the keyboard. On any desktop the agent can register its own prompt for the wallet and draw a
  window that asks for the password. A fingerprint, a security key or another device avoids a typed password. Not tested.
- The agent becomes root when the owner's `sudo` needs no password or the owner is in a group such as `docker` or `lxd`. The
  wallet has to refuse such an account. The stand checks it, the product does not yet.
- The downloaded key file can be read before the import.
- An agent can keep one prompt open and so delay the wallet.
- Not tested: a real desktop, an update of the package, and the two clients themselves. The probe is a program that does what
  their terminal could do.

### Support

| | Planned | Checked on 2026-12-27 |
| --- | --- | --- |
| System | Ubuntu 24.04, x64 | Yes, in a container without a desktop |
| Secret service | GNOME Keyring 46 | 46.1, real program with a bus of its own |
| Presence | polkit 124 with the prompt of the desktop | 124, real program with a prompt in the terminal |
| Session | GNOME on Wayland, systemd-logind | No, only a stand-in of logind |
| Codex, Claude Code | Blocked until W02 | No |

X11, KDE, other distributions, other places of the keyring program and ARM are not planned for the first release.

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
8. Build the isolation stand and run it as its README says, in the same Wayland session. Expected: `0 unexpected results`.
9. Remove the policy file. Write the versions of Ubuntu, GNOME and polkit and the results into the table above. Delete the four
   items with `desktop-check` in "Passwords and Keys": they are manifests and their copies, without credentials.

## Acceptance tests

- [ ] Record the Linux version, architecture and client permission mode. Demonstrate successful import, restart, full readback and removal using only markers. Verify a second profile is untouched.
- [ ] Simulate the platform-specific failures above. Verify no signer request, cached secret reuse or file fallback occurs. Restoration requires a fresh account and policy check.
- [ ] An unbound peer, stale request, automated approval or absent presence check cannot authorize a signature. Record any blocked mode in the support matrix.

## Implementation handoff

Use the private `@youknow/wallet` layout from [PR 143](https://github.com/germeslabs/youknow/pull/143) and the [market protocol](../mcp.md). Reconcile with W01 and the listed prerequisites before changing code. Use fixtures for dependencies that are still under review. The release targets buyer EOAs on Base Sepolia with test USDC only. Keep credentials and raw signatures outside the model and logs.

Implement only this ticket. Include the regression cases above and update the relevant English documentation. Run `pnpm --filter @youknow/wallet validate` once available, root `pnpm validate` and applicable native checks. Report commands, platform versions, results and blocked cases. Use synthetic data by default. Never perform a live signing operation without explicit owner approval.
