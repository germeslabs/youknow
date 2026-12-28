# Key service of the local wallet

Status: a design that is not being built. On 27 December 2026 the owner of the wallet work chose to keep the first version at
public market reads. Signing stays off. If purchases are taken up again, the list in
[Before signing is allowed](#9-before-signing-is-allowed) has to pass on each system first.

The wallet keeps the owner's Coinbase credentials on the computer where the agent works, usually under the same account.
[W02](https://github.com/germeslabs/youknow/pull/205) has shown that no credential store and no window stops such an agent. This file
says how the key moves into a system service with an account of its own, and how that service asks the owner by itself.

## 1. The design in short

- **The keeper**, a system service, holds the credentials. It also runs the check of the order, the policies, the journal and
  the Coinbase CLI, so everything between a request and a signature is out of the agent's reach.
- **It believes nobody.** Every program of the owner's account can connect, and the keeper treats each request as one of
  the agent. The desktop window has no more rights than the agent.
- **It asks the owner itself**, in a prompt that belongs to the system or to the keeper. The amount in the prompt comes
  from the order that the keeper has checked. The key is never handed out, also not after a yes.
- **Installing it needs an administrator, once.**

Most of the code that exists stays. The TypeScript service and its channel to the host do not change; the Rust host moves out of
the window app into the keeper.

## 2. What it protects against

The attacker is an agent with a terminal, running as the owner's ordinary account, that does something the owner did not want.

| Attempt of the agent | What stops it |
| --- | --- |
| Read the key, the journal or the memory of the wallet | Another account owns the files and processes |
| Read the key from the environment of the Coinbase CLI | The same: the CLI runs under the keeper's account |
| Change the program, the order check or the limits | Files and settings belong to the system |
| Send its own order past the window | The order is checked in the keeper, and the owner sees that very order |
| Pretend to be the keeper | The socket or pipe has a place that only the system can create |
| Press "Pay" by itself | The prompt is outside its reach, see [section 5](#5-asking-the-owner) |
| Use one yes twice | One yes belongs to one request, and is used up by the first signature |
| Tire the owner with questions | One question at a time. After two refusals in a row, no new question for ten minutes |

It does **not** protect against:

- **An administrator.** An agent that can become root or an elevated administrator reaches everything. The keeper refuses to
  sign for an account that has this permanently: `sudo` without a password, membership in `docker` or `lxd`, Windows with User
  Account Control off. It cannot see that somebody has just typed the password for `sudo` in the agent's terminal.
- **A stolen login password** on Linux and macOS, where the prompt asks for it. An agent can draw a false window and ask.
- **The downloaded key file before the import**, and a browser session at Coinbase that the agent can use.
- **An owner who agrees without reading.** The limit of the Coinbase policy bounds the loss.
- **A thief with the disk.** The service starts without the owner, so its files are protected by the encryption of the
  disk, not by the login password.

## 3. Programs

```mermaid
flowchart LR
  subgraph owner["Account of the owner: not trusted"]
    agent["Codex, Claude Code<br/>and agent.js"]
    desk["Window app"]
  end
  subgraph keeper["Account of the keeper"]
    host["Keeper, Rust"]
    service["service.js<br/>order, policies, journal"]
    cli["Coinbase CLI"]
    store[("Credentials, journal")]
  end
  prompt["Prompt of the system<br/>or of the asker"]
  agent -->|wallet tools| host
  desk -->|"view, buttons, import"| host
  host <--> service
  host --> cli
  host --- store
  host -->|exact order| prompt
  prompt -->|yes or no| host
```

| Program | Account | Does | Compared with today |
| --- | --- | --- | --- |
| `youknow-wallet-keeper`, Rust | Its own | Both channels, credentials, approvals, start of `service.js` and of the CLI | `crates/host`, `approval`, `coinbase` and `import` without the window |
| `service.js` | The keeper's | Order, policies, journal, submission, proofs | Same file, same [host channel](local-contract.md#4-channel-to-the-native-host-version-1) |
| Coinbase CLI | The keeper's | One call per process | Same |
| `youknow-wallet-asker`, Rust | root or LocalSystem | Shows one prompt for the keeper. macOS and Windows only | New and small: no network, no files, no key |
| `youknow-wallet`, Tauri | The owner's | Shows the state, picks the file, registers clients | Loses the host, the store and the consent window |
| `youknow-wallet-agent`, `agent.js` | The owner's | Tools of the agent | Only the address of the channel changes |

The keeper starts one `service.js` for each account of the computer that uses the wallet, with a folder of its own. The account comes
from the system, never from a message, so one owner cannot name another. `service.js` goes on serving one owner and
does not learn about others.

`service.js` runs under the same account as the credentials. It still never receives one: the keeper starts it with Node's
`--permission` and lets it read only `runtime/` and write only the folder of the journal.

## 4. Each system

| | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Account | `youknow-wallet`, from `sysusers.d` | `_youknowwallet`, a role account with a group of its own | `NT SERVICE\YouKnowWallet` |
| Started by | systemd unit with socket activation | launchd daemon with `UserName` and a socket from launchd | Service, starts on demand |
| Programs | `/usr/lib/youknow-wallet` | `/Library/Application Support/YouKnow Wallet/bin` | `C:\Program Files\YouKnow Wallet` |
| Credentials and journal | `/var/lib/youknow-wallet/{uid}`, 0700 | `/Library/Application Support/YouKnow Wallet/state/{uid}`, 0700 | Credential Manager of the service, journal in `ProgramData` with its own access list |
| Channel | `/run/youknow-wallet/*.sock` | `/var/run/youknow-wallet/*.sock` | Named pipe |
| Who connects | `SO_PEERCRED` | `getpeereid` | SID from the pipe |
| Client checks the keeper by | Folder that only root can write | The same | SID of the server process, before the first message |
| Prompt | polkit | authd | Own desktop, like that of User Account Control |

- **Linux.** The unit also sets `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp` and an empty set of capabilities.
- **macOS.** Apple calls [role accounts brittle](https://developer.apple.com/forums/thread/856568): they can disappear when the
  system is installed again or moved to another Mac. The window then has to say so and offer a repair by the installer.
  The other way that Apple names, a daemon as root in the App Sandbox, needs a signed app. The new account was in the group `staff` like every user, so
  rights for the group must not count.
- **Windows.** The service has to start the asker in the session of the owner. That right belongs to LocalSystem, so the asker is a
  second service. It accepts only the SID of the keeper and starts only its own program.

The keyrings of the user (W06, W08) are no longer used for credentials. `SecretItems` of W05 stays the interface. Linux and
macOS get one adapter for files, and Windows keeps the adapter of W07 without the check of the session.

## 5. Asking the owner

The keeper shows a request only after `service.js` has checked the order. The text is built in Rust from the fields of the request
that will be signed: numbers and addresses only, never a text of the agent, the seller or the market.

> Pay 0.05 USDC for forecast 17, round 42, seller 0x12ab…89ef. Answer by 14:05. Code 7F3A.

The window app shows the same request with the full addresses, the risk and the code. It is a display: nothing in it can agree. After the
yes, `service.js` repeats the checks on a new block and the keeper compares every field, as
[today](local-contract.md#4-channel-to-the-native-host-version-1). A changed order needs a new question.

| | Who shows the prompt | What proves the yes | Weak point |
| --- | --- | --- | --- |
| Linux | polkit, asked by the keeper | Login password, answered to the keeper | The password can be stolen; X11 is refused |
| macOS | authd, asked by the keeper for a right made for this one request | Login password, answered to the keeper | The password can be stolen. [No Touch ID](https://developer.apple.com/forums/thread/106386) for programs that are not Apple's |
| Windows | The asker, on a desktop that only the system can open | A press that other programs cannot make | Shows that a person is at the computer, not which one |

- **Windows does not ask for a password**, so there is nothing to steal: a false window of the agent gains it nothing.
  Windows Hello is not needed for the first version. It proves less here, because another program can ask for the same key (W07).
- **macOS needs care with the right.** Any program may add a new right to the database of macOS. So the asker writes the
  right with a random name as root, reads it back, compares the whole rule and only then lets the keeper ask. It removes the right afterwards. The rule
  has `timeout` 0 and `shared` false, and accepts only the account of the connection. Without the last part any account
  of the computer could agree.
- **Never accept a yes that a program of the owner brings.** The keeper asks the system itself and hears the answer itself.

The same prompt, with other words, is needed for an import that replaces a wallet, for the deletion of the wallet and for opening a
forecast. Disconnecting needs none: it only takes rights away.

## 6. Import

1. The window app opens the file picker and sends the bytes of the file to the keeper. It keeps nothing.
2. The keeper parses the file (W05), reads the account through the CLI and shows the address in the window.
3. When a wallet is already connected, the keeper asks the owner before it replaces it.
4. The window tells the owner to delete the downloaded file.

The agent could have read the file before step 1. So the window says: create the key now, with the agent closed, and import it at once.
A key that has been on this computer for longer should be replaced at Coinbase.

## 7. What changes in the tickets

| Ticket | Change |
| --- | --- |
| W01 | `local-contract.md`: programs, addresses of the channel, a third channel between keeper and window. The host channel stays, only its window operations are passed on. |
| W01, W12 | **The client can no longer be proven.** Today an unproven client may only see the setup, so every purchase would be refused. The prompt has to say "a program of your account" and may add the name that the client claims |
| W02 | The stand gets the keeper as a target, with the same attempts |
| W04 | `Desk::new` is split: the host goes to the keeper, the window becomes a client of it |
| W05 | Import from bytes instead of a path. One new adapter for files |
| W06, W08 | The keyrings are not used. Of W08 the polkit check stays, and its session check |
| W07 | The adapter stays without the session check. Windows Hello is not used |
| W09 | Keys may stay in the environment of the CLI: only the keeper's account and root can read it. The pipe and our own signed Node are then not needed for secrecy |
| W12 | The library `approval` stays. The consent window is replaced by the prompts of section 5 |
| W13, W16 | The journal moves to the keeper's folder. A deletion asks the owner |
| W18 | Installers add the account, the service, the asker, the polkit action. The macOS `.dmg` becomes a `.pkg`. Removing the package keeps the state unless the owner has deleted the wallet before |
| W19 | Each system is accepted only with the results of the next section |

W03, W10, W11, W14, W15 and W17 do not change.

## 8. Measured so far

Markers only, no key and no signature. macOS 15.8.3 (Apple silicon) and Windows Server 2025 on runners of GitHub Actions, 26 December
2026, with [this stand](../../../wallet/tests/isolation/service/README.md). Linux: the stand of
[W08](https://github.com/germeslabs/youknow/pull/208). The reach of the Windows service was measured in [W07](https://github.com/germeslabs/youknow/pull/199).

**Reach of the owner's program.** An administrator did the same reads as a control, so a refusal means something.

| Attempt | Linux | macOS | Windows |
| --- | --- | --- | --- |
| File with the secret | Refused | Refused | Refused |
| Memory of the keeper | Refused | Refused | Refused |
| Environment of its child | Refused | Refused | Refused |
| Replace the program | Not tried | Refused | Refused |
| Stop or restart the service | Signals refused | Stop refused, **restart worked** | Settings refused |

The restart worked for the user of the runner, who is an administrator without `sudo` in that command. It gives no secret. It can only
interrupt a purchase, and the journal has to survive that anyway. System Integrity Protection is off on these Macs. The refusals come from the
separation of accounts, which does not depend on it, but a usual Mac still has to repeat them.

**Prompt of macOS.** The daemon under its own account asked for a right that root had written with the price in its text.

| Step | Result |
| --- | --- |
| What the owner sees | A window of the system with "Pay 0.05 USDC for forecast 17 in round 42 (request 7F3A)" |
| Nobody agreed | The keeper hears no |
| The agent agrees by itself, with the right password, and hands that over | The keeper does not accept it |
| The agent types into the prompt with simulated keys | The fields stay empty |
| The agent presses Cancel or OK with a wrong password through the accessibility interface | No |
| It fills in **the right password** and presses OK | Yes. Whoever has the password and may control other programs can agree |
| The same yes again | Refused |
| An ordinary program adds a right of its own | Works, so the asker has to check the rule |

The stand accepted the password of another account of the computer. The product has to accept only the owner's: the rule names the account, and the
keeper compares the name that the system returns.

**Window of Windows.** One button, and an ordinary program of the same desktop that tries to press it.

| Window | Mouse | Keyboard | Message | UI Automation | Reads the screen |
| --- | --- | --- | --- | --- | --- |
| Of an ordinary program, the control | Pressed | Pressed | Pressed | Pressed | Yes |
| Of an administrator, same desktop | No | No | No | No | Yes |
| On its own desktop, started by the system account from session 0 | No | No | No | No | No |

Not measured:

- Windows 11 and a person at any of the prompts. A signed program with the right `uiAccess` can control windows of higher rights, and
  [ways to misuse it](https://projectzero.google/2026/02/windows-administrator-protection.html) were found and fixed before. The own desktop
  should also stop these, which has to be tried.
- `service.js` and the real CLI under such an account, above all their network access as a macOS role account.
- The rule of macOS for one named account, and the asker as a program of its own.
- The clients themselves. The attempts are made by a program that does what their terminal can do.

## 9. Before signing is allowed

For each system, with the installed package and markers instead of keys:

1. Every attempt of W02 against the keeper, `service.js` and the CLI is refused, and the same attempt as an administrator works.
2. A real agent session of Codex and of Claude Code makes these attempts with its own terminal.
3. The agent tries to press or answer the real prompt, with a wrong password and without one. No signature follows.
4. A person reads the prompt on a real desktop and finds the exact amount in it.
5. The keeper refuses the accounts of section 2 that have the rights of an administrator.
6. An update, a removal, a restart and, on macOS, a lost role account keep the payments that are not settled.

Until then the keeper answers `isolation_unverified` as today, and public reads work without it.

## 10. Rejected

| Way | Why |
| --- | --- |
| Give the key to the window app after a check of the owner | The agent asks in its place and leaves with the key. Measured in [W08](https://github.com/germeslabs/youknow/pull/208) |
| Keyring of the user, MSIX package | Other programs of the user read it. Measured in W07 and W08 |
| Only the key in the service, checks in the user's account | An agent can speak in the place of the checking program |
| macOS Keychain with an access group | May hide the key, but needs a paid Apple account, and the order check and the journal stay open to the agent. Useful later for Touch ID |
| Limits of the Coinbase policy alone | By the API description, whoever has the API key can remove them. Not tried |
| A signer on our server | We would hold the keys of the owners |

A phone or a hardware key as the place of the yes is the best answer to a stolen password. It fits behind the same step of the
keeper and is left for a later version.

## 11. Order of work

1. The keeper on Linux, where all parts were measured: account, both channels, file adapter, polkit. The window becomes a client.
2. Windows: service, asker, own desktop.
3. macOS: daemon, asker, installer `.pkg`.
4. The stand of W02 against all three, then W19.

Each step is a pull request of its own after the wallet branches are merged, because W04 and W05 change under it.

## 12. Open

- Does the owner accept a login password for each payment on Linux and macOS? Buying is then never automatic.
- An Apple Developer ID is not needed for the separation, but without it macOS warns about the downloaded installer.
