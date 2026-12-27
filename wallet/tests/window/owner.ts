import { type ChildProcess, execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { promisify } from "node:util";
import { expect, vi } from "vitest";

/** The computer of an owner before the wallet: a home folder of its own and two agents that already have settings. */
export function createOwner(clients: string) {
  // The temporary folder of macOS is so long that the address of the service would not fit into a Unix socket.
  const temporary = process.platform === "win32" ? tmpdir() : "/tmp";
  const home = realpathSync(mkdtempSync(join(temporary, "yk-")));
  const roaming = join(home, "AppData/Roaming");
  const local = join(home, "AppData/Local");
  if (process.platform === "win32")
    for (const folder of [roaming, local]) mkdirSync(folder, { recursive: true });

  const settings = { codex: join(home, ".codex/config.toml"), claude: join(home, ".claude.json") };
  const before = {
    codex: `# Written by hand\nmodel = "gpt-5.5"\n\n[mcp_servers.other]\ncommand = "node"\nargs = ["other.js"]\n`,
    claude: JSON.stringify({
      theme: "dark",
      mcpServers: { other: { type: "stdio", command: "node", args: ["other.js"] } },
    }),
  };
  mkdirSync(dirname(settings.codex));
  writeFileSync(settings.codex, before.codex);
  writeFileSync(settings.claude, before.claude);

  const env: Record<string, string> = {};
  let path = "";
  // oxlint-disable-next-line node/no-process-env -- the programs need the system settings of this computer
  for (const [name, value = ""] of Object.entries(process.env))
    if (/^path$/i.test(name)) path = value;
    // Not those of an agent that runs this test, nor its account, nor folders outside the new home.
    else if (!/^(ANTHROPIC|CLAUDE|CODEX|OPENAI|CDP|GITHUB|ACTIONS|XDG_\w+_HOME)/i.test(name))
      env[name] = value;
  const programs = join(clients, "node_modules/.bin");
  Object.assign(env, {
    PATH: programs + delimiter + path,
    HOME: home,
    USERPROFILE: home,
    APPDATA: roaming,
    LOCALAPPDATA: local,
    // On Windows Codex does not look at the variables above for its folder.
    CODEX_HOME: dirname(settings.codex),
    // Neither updates nor statistics.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  });
  /** As the owner types it, so Windows needs a shell to find `codex.cmd`. */
  const run = async (program: string, ...args: string[]) =>
    (
      await promisify(execFile)(program, args, {
        cwd: home,
        env,
        shell: process.platform === "win32",
        timeout: 90_000,
      })
    ).stdout;
  return { home, env, settings, before, run };
}

/**
 * Linux has a credential store only after a person logged in to a desktop. The app looks for it on the bus of systemd. When
 * the computer has a folder for that bus, this puts a keyring there, with a made-up password and in the new home. Needs the
 * packages gnome-keyring, dbus and libglib2.0-bin.
 */
export async function openKeyring(home: string): Promise<ChildProcess[]> {
  const runtime = `/run/user/${process.getuid?.()}`;
  if (process.platform !== "linux" || !existsSync(runtime)) return [];
  const address = `unix:path=${runtime}/bus`;
  const started: ChildProcess[] = [];
  if (!existsSync(join(runtime, "bus"))) {
    const args = ["--session", "--nofork", `--address=${address}`];
    started.push(spawn("dbus-daemon", args, { stdio: "ignore" }));
    await vi.waitFor(() => expect(existsSync(join(runtime, "bus"))).toBe(true), 10_000);
  }
  const keyring = spawn(
    "gnome-keyring-daemon",
    ["--foreground", "--unlock", "--components=secrets"],
    {
      env: { HOME: home, XDG_RUNTIME_DIR: home, DBUS_SESSION_BUS_ADDRESS: address },
      stdio: ["pipe", "ignore", "ignore"],
    },
  );
  started.push(keyring);
  keyring.stdin.end("made-up");
  const wait = ["wait", "--address", address, "--timeout", "10", "org.freedesktop.secrets"];
  await promisify(execFile)("gdbus", wait);
  return started;
}

/** Closes the window as a person does with its title bar, which is not a part of the page. */
export function closeWindow(pid: number): void {
  const [program, ...args] = closing(pid);
  execFileSync(program, args, { stdio: "pipe" });
}
function closing(pid: number): [string, ...string[]] {
  if (process.platform === "darwin") {
    const app = `first process whose unix id is ${pid}`;
    const button = `first button of window 1 whose subrole is "AXCloseButton"`;
    return ["osascript", "-e", `tell app "System Events" to tell (${app}) to click (${button})`];
  }
  if (process.platform === "win32") {
    const close = `if (-not (Get-Process -Id ${pid}).CloseMainWindow()) { exit 1 }`;
    return ["powershell", "-NoProfile", "-Command", close];
  }
  const windows = execFileSync("wmctrl", ["-lp"], { encoding: "utf8" }).split("\n");
  const found = windows.map((line) => line.split(/\s+/)).find((one) => one[2] === String(pid));
  if (!found?.[0]) throw new Error("There is no window to close");
  return ["wmctrl", "-i", "-c", found[0]];
}
