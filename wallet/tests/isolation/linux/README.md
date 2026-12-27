# A separate system user on Linux

Shows whether an agent can reach a wallet secret that belongs to another system user. The results and what they mean are in
[the Linux specification](../../../../docs/specs/wallet/w08-linux.md#a-separate-system-user).

- `keeper` is the simulated wallet: a D-Bus service with a made-up marker. It signs nothing real.
- `probe` is the agent. It runs as the owner's user and prints outcomes only.
- `run.py` installs both, runs every attempt as root first and then as the agent, answers the password prompt in the place of the
  owner, and removes everything. An attempt that fails for root too counts as an error, not as a protection.

The programs are in [`wallet/desktop/crates/isolation-linux/`](../../../desktop/crates/isolation-linux). They are not a part of
the product.

## Run it

**Only on a throwaway Ubuntu 24.04.** It needs root and adds two users, a D-Bus rule and a polkit action. If it is killed, they
stay: delete the users `youknow-wallet-stand` and `youknow-stand-owner` and the paths at the top of `run.py`.

```sh
sudo apt install dbus polkitd
cd wallet/desktop
cargo build -p youknow-wallet-isolation-linux
sudo python3 ../tests/isolation/linux/run.py --throwaway-computer
```

It takes about 40 seconds and ends with `0 unexpected results`. CI runs it on Linux in `wallet-native.yml`.

`allow_any` in `stand.policy` is wider than in the product, because a server has no desktop session.
