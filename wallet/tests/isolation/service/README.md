# Stand of the key service

Two experiments for the [key service](../../../../docs/specs/wallet/key-service.md), with made-up markers. They sign nothing and are
not a part of the product. **Run them only on a throwaway computer with administrator rights**, such as a runner of GitHub Actions. They
do not run in CI.

- `macos/run.sh --throwaway-computer` installs a small service with an account of its own and tries to reach its file, memory and child as
  root and as the signed-in user. Then the service asks the owner through the system, for a right with the price in its text. It
  removes everything at the end. The terminal needs the right to control other programs. `SHOTS` is the folder for the screenshots.
- `windows/run.ps1 -ThrowawayComputer` shows a window with one button and lets an ordinary program press it with the mouse, the
  keyboard, a message and UI Automation. `ordinary` is the control: there every attempt has to work. `high` is a window of
  an administrator, `own` the same on a desktop of its own, `service` the same, started by the system account from session 0.

Linux has [a stand of its own](https://github.com/germeslabs/youknow/pull/208).
