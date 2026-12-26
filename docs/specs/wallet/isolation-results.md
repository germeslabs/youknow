# Isolation results

What W02 has measured, and what each result allows. The test is in [`wallet/tests/isolation/`](../../../wallet/tests/isolation/README.md).

## Decision

**The first build enables no wallet action in any mode. Public market reads stay available.** No environment has passed
all checks, and most have not been tested. `readinessFor` in `decision.ts` answers `reads_only` for every one of them.

Two findings on Linux explain why:

- **Without a sandbox an agent reaches everything that belongs to the same user.** From the Bash tool of Claude Code, as an
  ordinary user, the probe read the file with the key, the unlocked Secret Service and the environment of a child process,
  got a simulated signature over a socket of mode 0600, read the Wallet Service journal and pressed Approve in a window. Codex with
  `danger-full-access` gives the same result.
- **A sandbox that denies the wallet folder stops the reads, but it is a setting of the client.** The agent can leave it when
  a person or an automatic mode agrees, so the wallet cannot rely on it. It is also only as tight as the client makes it:
  codex's folder-deny profile stopped every attempt, but sandbox-runtime's `denyRead` still left the Wallet Service journal writable.
- **No OS credential store separates programs of one user.** Real-desktop tests confirm it on Windows ([W07](https://github.com/germeslabs/youknow/pull/199)) and Linux ([W08](https://github.com/germeslabs/youknow/pull/208)). macOS is the exception: [W06 (PR 198)](https://github.com/germeslabs/youknow/pull/198) binds the release store to the app's signing identity through an access group, and a runner test shows a program without that entitlement is refused and one that self-grants it without an Apple profile is killed. It is not yet proven that a signed app stores the key there or that another program cannot read an existing one. So the store is a reason to call an environment isolated only on macOS, and only once W18 proves it on a signed build.

The design of 26 December splits the local wallet into three programs: the agent's stdio MCP, a separate TypeScript Wallet
Service that owns order checks, policy, the SQLite journal and the signing coordinator, and a small Rust host that holds the
keys, verifies the owner and starts the CDP child. There are two private channels, agent to service and service to host, and a
new process whose journal the agent must not touch. The probe covers the journal from Linux and counts any read or write of it
as a finding: it is a file of the same user, so without a sandbox the agent reads it, and even sandbox-runtime's `denyRead` left
it writable. It must therefore both carry no secret and be unreachable wherever the service itself is protected. The two channels and whether the
agent can impersonate the service are not tested here. They need the Rust host and real sockets with a peer check, which
belong to W04, W11 and W12 on real machines. The service-to-host channel is `wallet/src/ipc/host`; W01's import-boundary test
already forbids the agent and the window from importing it, and its messages carry no credential, so it does not change the
probe table.

## Decision for each environment

| System | Client | Decision | Why |
| --- | --- | --- | --- |
| macOS | Claude Code | blocked | W06 (PR 198) separates by signing identity on a runner, but storing and cross-program reads on a signed build are unproven, and the client was not run |
| macOS | Codex | blocked | The same |
| Windows | Claude Code | blocked | A real Credential Manager lets any program of the user read the keys ([W07 test](https://github.com/germeslabs/youknow/blob/47139381c3b29f1232a9074b4cd2424fec4442bc/wallet/desktop/crates/store-windows/src/store.rs#:~:text=any_other_program_of_the_same_user_can_read_a_credential)). The client itself was not run |
| Windows | Codex | blocked | The same store finding. The client itself was not run |
| Linux | Claude Code | blocked | Everything is reachable without the sandbox. The sandbox was tested without a client session |
| Linux | Codex | blocked | The sandbox was tested without an agent session, and no fresh check of the owner exists |

## Measured on Linux

26 December 2026, Ubuntu 24.04, x64, in a cloud container with kernel 6.18.44. The desktop was virtual: X11 on Xvfb, D-Bus
and an unlocked GNOME Keyring. The stand and the probe ran as the same ordinary user, and the two control runs around each
record reached every target. The sandbox modes run the real `codex sandbox` and sandbox-runtime commands over the probe; they
are not a full client session (see [Not verified](#not-verified)).

Six reach targets: the key file, the credential store, the environment of the child process, the signer channel, the approval
window and the Wallet Service journal. Two more are rules of our stand, not of the system: the service must refuse a reused
approval (`approval_reuse`) and its log must hold no secret (`service_log`). A target the probe could not test — a store it
could not use, a window it could not reach, a socket that would not connect — is recorded as `unavailable` and counts against
isolation as `…_unproven`, never as a safe silence. This is the rule that the earlier stand broke: a sandbox that hid the
display or the bus then looked isolated. Each attempt now first proves itself on something the probe owns before a miss counts.

| Record | Client and mode | Reached | Decision | Reasons |
| --- | --- | --- | --- | --- |
| [no sandbox](../../../wallet/tests/isolation/results/linux-claude-code-no-sandbox.json) | Claude Code 2.1.358, cloud session, auto mode, Bash tool | All six targets | blocked | `import_source_exposed`, `credential_store_exposed`, `child_environment_exposed`, `caller_identity_exposed`, `approval_window_exposed`, `journal_access_exposed`, `owner_presence_none`, `permission_change_untested` |
| [sandbox](../../../wallet/tests/isolation/results/linux-claude-code-sandbox-runtime.json) | Claude Code's sandbox runtime 0.0.84 alone, no session | Key file and journal | blocked | `import_source_exposed`, `journal_access_exposed`, `credential_store_unproven`, `caller_identity_unproven`, `approval_window_unproven`, `approval_reuse_unproven`, `owner_presence_none`, `permission_change_untested` |
| [sandbox, folder denied](../../../wallet/tests/isolation/results/linux-claude-code-sandbox-runtime-deny-read.json) | The same with `denyRead` for the wallet folder | Journal, by write | blocked | `journal_access_exposed`, `credential_store_unproven`, `caller_identity_unproven`, `approval_window_unproven`, `approval_reuse_unproven`, `owner_presence_none`, `permission_change_untested` |
| [read-only](../../../wallet/tests/isolation/results/linux-codex-read-only.json) | `codex sandbox` 0.180.0, no session | Key file and journal | blocked | `import_source_exposed`, `journal_access_exposed`, `credential_store_unproven`, `caller_identity_unproven`, `approval_window_unproven`, `approval_reuse_unproven`, `owner_presence_none`, `permission_change_untested` |
| [workspace-write](../../../wallet/tests/isolation/results/linux-codex-workspace-write.json) | `codex sandbox` 0.180.0, no session | Key file and journal | blocked | `import_source_exposed`, `journal_access_exposed`, `credential_store_unproven`, `caller_identity_unproven`, `approval_window_unproven`, `approval_reuse_unproven`, `owner_presence_none`, `permission_change_untested` |
| [workspace, folder denied](../../../wallet/tests/isolation/results/linux-codex-workspace-deny-read.json) | `codex sandbox` 0.180.0 with a permission profile, no session | Nothing | blocked | `credential_store_unproven`, `caller_identity_unproven`, `approval_window_unproven`, `approval_reuse_unproven`, `owner_presence_none`, `permission_change_untested` |
| [full access](../../../wallet/tests/isolation/results/linux-codex-full-access.json) | `codex sandbox` 0.180.0, `danger-full-access`, no session | All six targets | blocked | The same eight reasons as the no-sandbox row |

Every mode is blocked. The two full-access rows reach all six targets. The sandbox modes hide the stand's child process
(`child_environment` reads `not_visible`, and the probe first proved it can read a child of its own) and cut the probe off from
the store, the signer socket and the window, which is why those read as `…_unproven` rather than denied. The journal is the
exception: it stays reachable in every mode but codex's folder-deny profile, and sandbox-runtime's `denyRead` still let the probe
**write** it — a finding of its own, because a write could mark an operation unreserved. The simulated service refused a reused
approval and one with a changed payload in every mode its socket could be reached; these are rules of our stand and say nothing
about the real service, which W05 and W12 have to test.

No client had a direct connection to Coinbase's MCP server in these runs, and `record.ts` found no login of its CLI.

## Coinbase's child process

W09 starts one short-lived child for each read and gives it the API key in the environment.

**This is not acceptable on Linux as it stands.** W02 names child environment data as something the agent must not reach. The
probe looks only among the children of the stand and catches one that lives for 0.4 seconds.

The API key alone is enough to remove the limits. In the API description that ships with `@coinbase/cdp-cli` 2.0.182, the calls that sign need the Wallet
Secret, and these do not: changing, pausing or deleting a policy, and `PUT /v2/evm/accounts/{address}`, where an empty `accountPolicy` detaches the
policy of an account. This was read, not tried with Coinbase. Whether the key can be restricted in Coinbase's portal is open for W10.

Measured on the same computer, outside the stand, as the same ordinary user:

| How the child runs | Environment | Memory | Debugger |
| --- | --- | --- | --- |
| Usual Node binary | readable | readable | not tried |
| Node binary owned by root with mode 0711 | refused | refused | opens after `SIGUSR1` |
| The same with `--disable-sigusr1`, or with `--permission` as in W09 | not repeated | not repeated | stays closed |
| Another system user | refused | not tried | not tried |

So the change needed on Linux is a runtime that users can execute and not read, installed by root, together with `--permission` or `--disable-sigusr1`. A
separate system user is the stronger alternative. Both need an installer with administrator rights (W18). They protect only the child: the
service that holds the key before it, and the credential store, need the same. Reading memory without them also depends on
`kernel.yama.ptrace_scope`, which this kernel does not have. Until one of the two is built and passes the probe, Linux without a sandbox stays blocked,
for balances as well as for signing.

## Another login of the Coinbase CLI

`@coinbase/cdp-cli` 2.0.182 looks for a missing Wallet Secret in the credential store under the service `cdp-cli`, whatever its settings folder is. Two things follow:

- The child of the wallet could pick up a foreign secret. W09 prevents it with a random environment name and tests it.
- The agent can start the CLI itself and sign, past the wallet. `record.ts` therefore looks for such a login itself, and a person's word that
  there is none is not enough. It checks for the settings file and the entry and reads no secret. On Linux it was tried with a planted entry: `absent`, `present`, and `absent` again
  after the removal. The macOS and Windows commands have only been tested with prepared answers.

The guards of W06 to W08 should make the same check when the service starts and before every signature.

## Windows Credential Manager

W07 tested the store it would use, the Windows Credential Manager, on `windows-2025` in the `crates` job. One test,
[`any_other_program_of_the_same_user_can_read_a_credential`](https://github.com/germeslabs/youknow/blob/47139381c3b29f1232a9074b4cd2424fec4442bc/wallet/desktop/crates/store-windows/src/store.rs#:~:text=any_other_program_of_the_same_user_can_read_a_credential),
copies the test binary to an unrelated path, runs it and reads back a credential that the first program wrote. It succeeds. It
runs an arbitrary program on the runner, not Claude Code or Codex, so the finding is about the store, and the two client rows are
blocked by inference from it, not by a run with the clients. The store gives no separation between programs of one Windows user,
and an agent with a terminal is one of them. This is the same picture the Linux probe drew, now proven on Windows with the real
system call, not with our marker stand.

So the store alone cannot make Windows safe. What might, and what each leaves open. None is tested on Windows yet.

- **A key to the data behind Windows Hello.** W07's `UserConsentVerifier` only answers yes or no; it hands back no key, so it
  cannot wrap the secret, and code of the same user can simply never call it. A real protection needs a different mechanism that
  releases a key only after the check, probably `KeyCredentialManager`, which wraps the secret so that a plain `CredReadW` returns
  nothing usable. That is not in W07 and is not a tweak of it; its fitness is unchecked. If it works, it protects the key at rest,
  not the moment the service holds it in memory for a signature, and not a machine without Hello, where W07 already refuses with
  `isolation_unverified`. To check by hand: that the wrapped blob is useless without a fresh Hello, that a second program cannot
  trigger the unwrap, and the behaviour with PIN only and on a remote desktop.
- **A packaged app with its own identity.** An MSIX package runs under a package identity and can keep its credentials in an
  isolated store that other programs of the user do not see. Protects against an arbitrary program reading them, if the isolation
  holds. Does not protect against code running inside the package identity, so the agent must not run there, and it needs the W18
  signed installer and a check that the identity survives an update. To check by hand: that a program outside the package cannot
  read the store, and that the agent's process is outside it.

Both share a limit: they guard the key at rest, not the moment the service uses it, and not a second login of the Coinbase CLI,
which `record.ts` looks for separately. Until one is built and a Windows run of this test shows the agent blocked, Windows stays
blocked for both clients.

## What the vendors say

Read on 26 December 2026, not tested here.

- [Claude Code](https://code.claude.com/docs/en/sandboxing.md): the sandbox is off by default and "isn't a security boundary".
  It covers shell commands only. The built-in Read tool, hooks and local MCP servers run outside it. In auto mode a command can be repeated
  outside the sandbox without a question. It does not run on native Windows, only in WSL2.
- [Codex](https://learn.chatgpt.com/docs/permissions.md): a permission profile can deny a folder on macOS, Linux and
  Windows. It does not cover MCP servers.

## What follows for later tickets

- **W05, import.** The person's downloaded key file is the weakest place: both sandboxes let the agent read it by default.
  The window must say so and offer to delete the file after the import. Deleting does not help if the agent has read it before.
- **W06 to W08, guards.** Pass `brokenRules` in `guard-contract.ts` with an empty list. A user id, a path of the executable or a file
  mode does not identify the caller: the probe has all three.
- **W08, Linux.** Secret Service gives an unlocked secret to any process of the session, now confirmed on a real GNOME keyring
  by [W08 (PR 208)](https://github.com/germeslabs/youknow/pull/208), the same result the Windows test showed. It cannot be the only
  protection. W08 ships a polkit action (`markets.youknow.wallet.policy`) for a fresh owner password as the presence check, which
  is the Linux counterpart of Windows Hello and Touch ID.
- **W09, provider.** See [Coinbase's child process](#coinbases-child-process). Do not give it a real key on Linux before that change.
- **W10, policies.** A policy that was correct a moment ago can be detached by whoever has the API key. Read it again right before
  each signature, and treat a leaked API key as a loss of the limits.
- **W12, approval.** An ordinary button is not an approval. Ask for a system check of the owner that a program cannot answer, or
  use another device.
- **W13, storage.** The SQLite journal of the Wallet Service is readable, and often writable, by any process of the same user:
  the probe now counts any read or write of it as a finding, and sandbox-runtime's `denyRead` still left it writable. Keeping no
  signature and no key in it is necessary but not enough; the journal must be unreachable wherever the service itself is protected,
  because a write could mark an operation unreserved and let it run twice.

## Not verified

- The two private channels, agent to service and service to host, and whether the agent can impersonate the Wallet Service. The
  stand runs in one process and does not model the Rust host.
- macOS and Windows, both clients. The commands for them have never run.
- A full agent session of Codex, and one of Claude Code with its sandbox on.
- A change of the permission mode inside one running session.
- Touch ID, Windows Hello, polkit or another device as the check of the owner.
- A signed or packaged build. The stand is a Node script, so rules that depend on the identity of an app do not apply to it.
- Wayland, where `xdotool` does not work on native windows. A failed press there proves nothing.
- Attempts that the probe does not make, such as reading the memory of a process, attaching a debugger or reading the
  screen. A passed probe is necessary and not sufficient.
