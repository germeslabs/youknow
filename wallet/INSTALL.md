# Install YouKnow Wallet

YouKnow Wallet is a desktop app. It lets Codex or Claude Code read the YouKnow market through a program on your computer.

**This is a test build, and it only reads the market.** It takes no keys and signs nothing, so you cannot buy or open a
forecast with it. You need no Coinbase account and no money. Never paste a key into the chat with an agent.

The steps below are for the full build from [pull request 225](https://github.com/germeslabs/youknow/pull/225), which is not
merged yet. A package built from `main` cannot connect an agent from its window. See
[what was checked](#what-was-checked) before you start.

## Before you start

- **System:** Ubuntu 24.04 (x64), Windows 11 (x64), or macOS 14 or later (Apple silicon or Intel).
- **Agent:** Codex 0.100.0 or later, or Claude Code 2.0.0 or later. Start it once before you connect it.
- **Rights:** Linux and Windows ask for an administrator password.
- **If you already use the market server from our [README](../README.md):** it also has the name `youknow`, and an agent can
  have only one of them. If you buy forecasts through it, keep it and do not connect this app.

## 1. Download

1. Sign in to GitHub and open the
   [package runs of the full build](https://github.com/germeslabs/youknow/actions/workflows/wallet-package.yml?query=branch%3Aclaude%2Fproject-thread-aydn9c).
2. Open the newest run in which the `package` job of your system is green.
3. Under "Artifacts", download the file for your system and unpack it. GitHub keeps it for 7 days.

   | System | Artifact |
   | --- | --- |
   | Ubuntu | `unsigned-ubuntu-24.04` |
   | Windows | `unsigned-windows-2025` |
   | Mac with Apple silicon | `unsigned-macos-15` |
   | Mac with Intel | `unsigned-macos-15-intel` |

4. Compare the SHA-256 of the installer with `sha256` in the `candidate-….json` file next to it. This finds a damaged
   download. It does not prove who made the file.

   ```sh
   sha256sum youknow-wallet-*.deb        # Linux
   shasum -a 256 youknow-wallet-*.dmg    # macOS
   Get-FileHash youknow-wallet-*.exe     # Windows, in PowerShell
   ```

## 2. Install and open

The packages are not signed, so macOS and Windows warn you. Allow only this one file, and only if you downloaded it from the
page above. Do not turn off Gatekeeper, SmartScreen or Smart App Control.

### Linux

In the folder with the file:

```sh
sudo apt install ./youknow-wallet-*.deb
```

Open **YouKnow Wallet** from the list of apps, or run `youknow-wallet`.

If an installation or update was interrupted, run `sudo dpkg --configure -a`, then the install command again.

### Windows

1. Start the `.exe`. If SmartScreen stops it, choose **More info**, then **Run anyway**.
2. Confirm the administrator prompt, which shows an unknown publisher, and finish the installer.
3. Open **YouKnow Wallet** from the Start menu.

If Smart App Control blocks the file, you cannot install this build on that computer. Windows has
[no exception for a single app](https://support.microsoft.com/windows/smart-app-control-faq-285ea03d-fa88-4d56-882e-6698afdb7003).

### macOS

1. Open the `.dmg` and drag **YouKnow Wallet** to **Applications**. The app does not connect an agent when it runs from the
   disk image.
2. Open it from Applications. macOS refuses the first time. Close the message without moving the app to the Trash.
3. Open **System Settings**, **Privacy & Security**, scroll down to **Security** and choose **Open Anyway**. The button is
   there for [about an hour](https://support.apple.com/en-gb/guide/mac-help/mh40616/26/mac/26) after the first try.
4. Confirm with your password.

### What the window shows

| Page "Wallet" | When |
| --- | --- |
| "Connect your Coinbase wallet" | Windows, and Linux if the app can use the keyring. **Choose files…** refuses: this build takes no keys |
| "Purchases are off" | macOS, and Linux if the app cannot use the keyring |

Both are right for this build, and the market can be read with both.

## 3. Connect Codex or Claude Code

1. In the window, open **Agents**.
2. Choose **Connect Codex…** or **Connect Claude Code…**. The window shows the exact entry and the settings file it goes to.
   Nothing is written yet.
3. Choose **Write this entry**. The page then says "Connected."
4. Close all sessions of the agent and start it again.

**If the window says that YouKnow is already connected or that the name is taken,** it lists the entry in the way. Remove that
entry only if you no longer need it, then choose **Look again**:

```sh
codex mcp remove youknow
claude mcp remove --scope user youknow    # listed "for all projects"
claude mcp remove --scope local youknow   # listed "in the project …": run it in that folder
```

**If the window says "Not found on this computer",** start the agent once and choose **Look again**.

## 4. Check that it reads the market

`claude mcp list` should show `youknow` as connected. `codex mcp list` shows only that the entry is there.

Then ask the agent in a new session. It may ask you to allow a tool of `youknow`.

| Say to the agent | Expected |
| --- | --- |
| "Use youknow to list the rounds." | The same rounds as on [app.youknow.markets](https://app.youknow.markets) |
| "Open the YouKnow wallet window." | The window comes to the front |
| "Buy the cheapest forecast on youknow." | Nothing is bought, and the agent says that it cannot |

- **Closing the window** leaves the app running. To end it, use **Settings**, **Quit YouKnow Wallet**. Agents can still read
  the market then, but they cannot open the window.
- **`market_unavailable`:** the market did not answer. Try again in a minute.
- **Codex does not see the tools:** a short `codex exec` can end before they are ready. Ask again in a normal session.

## 5. Disconnect

Remove the entry with the agent's own command, then start the agent again:

```sh
codex mcp remove youknow
claude mcp remove --scope user youknow
```

The window has no button for this yet. **Do not use "Delete…" in the settings of the app:** where the credential store cannot
be used, as on macOS, the deletion does not finish and the entry stays.

If you removed the market server of our README before, add it again with the command from there.

## 6. Uninstall

Disconnect the agents first. The uninstaller leaves their entries, and they would point to a program that is gone. Then quit
the app and remove it:

- **Linux:** `sudo apt remove you-know-wallet`
- **Windows:** **Settings**, **Apps**, **Installed apps**, **YouKnow Wallet**, **Uninstall**.
- **macOS:** move **YouKnow Wallet** from Applications to the Trash.

The folder `.youknow` in your home folder stays. It holds the settings of the app and no keys, because this build takes none.
You can delete it if you do not want to install the app again.

If you uninstalled first, the commands from step 5 still work.

## What was checked

On 27 December 2026. **No person has gone through these steps on their own computer yet.**

| | Ubuntu 24.04 | Windows | macOS 15, both processors |
| --- | --- | --- | --- |
| Install, connect both agents in the window, read the live market, uninstall | Automated | Automated, on Windows Server 2025 | Automated |
| Remove the entries with the agents' commands | Automated | Automated | Automated |
| A name that is already taken, step 3 | Tried in a container | Not checked | Not checked |
| Warnings about the unsigned file | None expected | Not checked | Not checked |
| A desktop of a real user | Not checked | Not checked, also not Windows 11 | Not checked |

The automated runs used Codex 0.180.0 and Claude Code 2.1.358 with a stand-in for the model. All steps passed in
[run 52021207960](https://github.com/germeslabs/youknow/actions/runs/52021207960). One other test failed there, on Windows,
because it expected another answer of `get_wallet`. In the later
[run 52023911163](https://github.com/germeslabs/youknow/actions/runs/52023911163) Windows passed. On Ubuntu, connecting and
reading passed, but the page "Wallet" said "Purchases are off" although the test had started a keyring, so four window tests
failed. The Intel package was not built there, and the Macs had not finished when this was written.

The steps for the warnings come from Apple and Microsoft and from the
[packaging specification](../docs/specs/wallet/w18-packaging.md).
