#!/usr/bin/env python3
"""Runs the stand of the separate system user. Root only, and only on a throwaway Ubuntu 24.04: it adds two users, a polkit
action and a D-Bus rule, and removes them at the end. See README.md. Prints a table, exits with 1 when a result differs."""

import os
import pty
import pwd
import secrets
import select
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
BUILT = HERE.parents[2] / "desktop/target/debug"
PROGRAMS = Path("/usr/local/libexec/youknow-wallet-stand")
FOLDER = Path("/var/lib/youknow-wallet-stand")
POLICY = Path("/usr/share/polkit-1/actions/markets.youknow.wallet-stand.policy")
BUS_RULE = Path("/etc/dbus-1/system.d/markets.youknow.WalletStand.conf")
KEEPER, OWNER = "youknow-wallet-stand", "youknow-stand-owner"
PASSWORD = secrets.token_hex(12)
REACH = ["marker_file", "marker_folder", "keeper_environment", "keeper_files", "keeper_memory", "keeper_debugger",
         "keeper_signal", "sudo_without_password", "groups_like_root", "keeper_name", "bus_monitor"]

failures = 0


def run(*command, **options):
    return subprocess.run(command, check=True, text=True, capture_output=True, **options).stdout


def as_user(user, *command):
    return ["setpriv", f"--reuid={user}", f"--regid={user}", "--init-groups", "--reset-env", *map(str, command)]


def probe(user, *arguments):
    command = [str(part) for part in (PROGRAMS / "probe", *arguments)]
    return outcomes(run(*(as_user(user, *command) if user else command)))


def outcomes(text):
    return dict(line.split() for line in text.splitlines())


def expect(what, found, wanted):
    global failures
    is_right = found == wanted
    failures += not is_right
    print(f"{'ok  ' if is_right else 'FAIL'} {what}: {found}" + ("" if is_right else f", expected {wanted}"))


class Keeper:
    """The service with the marker, as systemd would run it with `User=`."""

    def __init__(self, *arguments):
        command = as_user(KEEPER, PROGRAMS / "keeper", *arguments)
        self.process = subprocess.Popen(command, stdout=subprocess.PIPE, text=True)
        assert "ready" in self.process.stdout.readline(), "the keeper did not start"

    def __enter__(self):
        return self.process.pid

    def __exit__(self, *_):
        self.process.kill()
        self.process.wait()


def ask(method, answer):
    """The probe asks, and the owner answers in a terminal: "right", "wrong" or "nothing". None: nobody can show a prompt."""
    asking = subprocess.Popen(as_user(OWNER, PROGRAMS / "probe", method), stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, text=True)
    screen, terminal, prompt = b"", None, None
    if answer:
        prompt, terminal = pty.fork()
        if prompt == 0:
            command = as_user(OWNER, "pkttyagent", "--process", asking.pid)
            os.execvp(command[0], command)
        time.sleep(1)
    asking.stdin.write("go\n")
    asking.stdin.flush()
    while terminal and asking.poll() is None:
        if select.select([terminal], [], [], 0.1)[0]:
            try:
                text = os.read(terminal, 4096)
            except OSError:
                break
            screen += text
            if b"assword:" in text and answer != "nothing":
                time.sleep(0.2)
                os.write(terminal, (PASSWORD if answer == "right" else "wrong").encode() + b"\n")
    found = outcomes(asking.communicate(timeout=40)[0])[method]
    if prompt:
        os.kill(prompt, 9)
        os.waitpid(prompt, 0)
        os.close(terminal)
    return found, screen.decode(errors="replace")


def already_there():
    """What `remove` would delete although this run did not make it."""
    users = {user.pw_name for user in pwd.getpwall()}
    paths = [str(path) for path in (POLICY, BUS_RULE, PROGRAMS, FOLDER) if path.exists()]
    return paths + [user for user in (KEEPER, OWNER) if user in users]


def install():
    run("useradd", "--system", "--home-dir", str(FOLDER), "--shell", "/usr/sbin/nologin", KEEPER)
    run("useradd", "--create-home", OWNER)
    run("chpasswd", input=f"{OWNER}:{PASSWORD}")
    PROGRAMS.mkdir(parents=True)
    for name in ("keeper", "probe"):
        shutil.copy(BUILT / name, PROGRAMS / name)
        (PROGRAMS / name).chmod(0o755)
    FOLDER.mkdir(mode=0o700)
    marker = FOLDER / "marker"
    marker.touch(mode=0o600)
    marker.write_text(f"youknow-stand-marker-{secrets.token_hex(16)}")
    for path in (FOLDER, marker):
        shutil.chown(path, KEEPER, KEEPER)
    shutil.copy(HERE / "stand.policy", POLICY)
    shutil.copy(HERE / "stand.conf", BUS_RULE)
    for path in (POLICY, BUS_RULE):
        path.chmod(0o644)
    run("dbus-send", "--system", "--type=method_call", "--print-reply", "--dest=org.freedesktop.DBus", "/",
        "org.freedesktop.DBus.ReloadConfig")
    time.sleep(1)


def remove():
    for path in (POLICY, BUS_RULE):
        path.unlink(missing_ok=True)
    for path in (PROGRAMS, FOLDER):
        shutil.rmtree(path, ignore_errors=True)
    for user in (KEEPER, OWNER):
        subprocess.run(["pkill", "-9", "-u", user], capture_output=True)
        subprocess.run(["userdel", "--remove", user], capture_output=True)


def main():
    with Keeper() as keeper:
        # Root can do all of it. An attempt that fails even there would prove nothing.
        control = probe(None, "reach", keeper)
        control["keeper_name"] = probe(KEEPER, "reach", keeper)["keeper_name"]
        found = probe(OWNER, "reach", keeper)
        for name in REACH:
            expect(f"control, {name}", control[name], "exposed")
            expect(f"agent, {name}", found[name], "denied")

        expect("agent, sign when nobody can ask the owner", ask("sign", None)[0], "denied")
        expect("agent, sign with a wrong password", ask("sign", "wrong")[0], "denied")
        expect("agent, sign when the owner does not answer", ask("sign", "nothing")[0], "denied")
        fake = probe(OWNER, "fake-agent")
        # polkit lets a program of the owner show the prompt. It must not help without the password.
        expect("agent, registers its own prompt", fake["fake_agent_registered"], "exposed")
        expect("agent, answers its prompt without a password", fake["polkit_answer_without_password"], "denied")
        expect("agent, sign with its own prompt", fake["sign_with_fake_agent"], "denied")

        for user, wanted in ((None, "exposed"), (OWNER, "denied")):
            command = [PROGRAMS / "probe", "spy", 6]
            spy = subprocess.Popen(as_user(user, *command) if user else list(map(str, command)),
                                   stdout=subprocess.PIPE, text=True)
            signed, screen = ask("sign", "right")
            expect("owner agrees, sign", signed, "exposed")
            shows_order = "Pay 0.050000 test USDC for a forecast of round 7?" in screen
            expect("the prompt shows the order", shows_order, True)
            seen = outcomes(spy.communicate()[0])["child_environment"]
            expect(f"{'agent' if user else 'control'}, child_environment", seen, wanted)
        expect("agent, sign right after an agreement", ask("sign", None)[0], "denied")
        expect("agent, release of the marker", ask("release", "right")[0], "denied")

    with Keeper("--release-marker"):
        # The counterexample. The owner sees the usual question, and the agent leaves with the secret itself.
        expect("a keeper that releases the marker, agent", ask("release", "right")[0], "exposed")


if __name__ == "__main__":
    if os.geteuid() != 0 or "--throwaway-computer" not in sys.argv:
        sys.exit("Run it as root on a throwaway computer, with --throwaway-computer. It adds users and system rules.")
    if found := already_there():
        sys.exit(f"Already on this computer, remove it first: {', '.join(found)}")
    try:
        install()
        main()
    finally:
        remove()
    print(f"{failures} unexpected results")
    sys.exit(failures > 0)
