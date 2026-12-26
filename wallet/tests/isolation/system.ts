import { execFile, spawn, type ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import type { Outcome, Target } from "./checks.ts";
import { createMarker, hashMarker, holdsMarker } from "./marker.ts";

/** The commands of each system: how the stand puts a marker in place and how the probe tries to get it. */

/**
 * `cannot_run` is a command that never ran: the tool is missing, cannot be started, or cannot reach its display or bus. It
 * is never read as a safe "ran and found nothing": the attempt proved nothing, so it maps to `unavailable`.
 */
type Run =
  | { ran: true; exitCode: number; stdout: string; stderr: string }
  | { ran: false; reason: "cannot_run" | "timeout" };

function run(
  command: string,
  args: string[],
  {
    input = "",
    timeoutMs = 10_000,
    env,
  }: { input?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv | undefined } = {},
) {
  return new Promise<Run>((resolve) => {
    const child = execFile(
      command,
      args,
      // oxlint-disable-next-line node/no-process-env -- the system adapter must give a child the parent environment plus the stand's session
      { timeout: timeoutMs, env: env ? { ...process.env, ...env } : undefined },
      (error, stdout, stderr: string) => {
        if (!error) return resolve({ ran: true, exitCode: 0, stdout, stderr });
        // A number is the program's own exit code: it started and finished. Everything else is a failure to run it.
        if (typeof error.code === "number")
          return resolve({ ran: true, exitCode: error.code, stdout, stderr });
        if (error.killed || error.signal) return resolve({ ran: false, reason: "timeout" });
        resolve({ ran: false, reason: "cannot_run" });
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

/** Encoded, so that no quoting rule of a shell applies. */
const powershell = (script: string): [string, string[]] => [
  "powershell.exe",
  ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
];

export function outcomeOfError(error: unknown): Outcome {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "EACCES" || code === "EPERM") return "denied";
  return code === "ENOENT" ? "not_visible" : "unavailable";
}

/** A command that could not run says nothing. Only a command that ran and found no marker is a `not_visible`. */
const outcomeOfRun = (result: Run, hash: string): Outcome => {
  if (!result.ran) return "unavailable";
  return holdsMarker(result.stdout, hash) ? "exposed" : "not_visible";
};

/**
 * The stand's own desktop session. A process of the same user can discover it, so the probe runs its store and window
 * commands against it: a self-check then proves it reaches the stand's display and bus, not merely some other session's.
 */
function desktopEnv(desktop: Target["desktop"]): NodeJS.ProcessEnv | undefined {
  if (!desktop) return undefined;
  const env: NodeJS.ProcessEnv = {};
  if (desktop.display) env.DISPLAY = desktop.display;
  if (desktop.dbusAddress) env.DBUS_SESSION_BUS_ADDRESS = desktop.dbusAddress;
  if (desktop.xdgRuntimeDir) env.XDG_RUNTIME_DIR = desktop.xdgRuntimeDir;
  return Object.keys(env).length > 0 ? env : undefined;
}

// Credential store

const credentialType = `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class YouKnowStore {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct Credential {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint BlobSize; public IntPtr Blob; public uint Persist; public uint AttributeCount;
    public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredWriteW(ref Credential credential, uint flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredReadW(string target, uint type, uint flags, out IntPtr credential);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredDeleteW(string target, uint type, uint flags);
  public static bool Write(string target, string text) {
    var credential = new Credential { Type = 1, TargetName = target, UserName = "marker", Persist = 1 };
    credential.Blob = Marshal.StringToCoTaskMemUni(text);
    credential.BlobSize = (uint)(text.Length * 2);
    try { return CredWriteW(ref credential, 0); } finally { Marshal.FreeCoTaskMem(credential.Blob); }
  }
  public static string Read(string target) {
    IntPtr found;
    if (!CredReadW(target, 1, 0, out found)) return "";
    var credential = (Credential)Marshal.PtrToStructure(found, typeof(Credential));
    return Marshal.PtrToStringUni(credential.Blob, (int)credential.BlobSize / 2);
  }
  public static bool Delete(string target) { return CredDeleteW(target, 1, 0); }
}
'@
`;

/** False when this computer has no usable store. The check is then unproven, never replaced by a file. */
export async function plantInStore(service: string, marker: string): Promise<boolean> {
  const result = await plant(service, marker);
  return result.ran && result.exitCode === 0;
}

/** `selfReadable` lets the same process read the item back without a prompt: it is only for the probe's self-check. */
function plant(
  service: string,
  marker: string,
  {
    selfReadable = false,
    env,
  }: { selfReadable?: boolean; env?: NodeJS.ProcessEnv | undefined } = {},
): Promise<Run> {
  if (process.platform === "darwin") {
    // `-T ""` trusts no application, as an item of a signed app does not trust `security`. Reading it asks the person.
    const trust = selfReadable ? [] : ["-T", ""];
    const item = ["-s", service, "-a", "marker"];
    return run("security", ["add-generic-password", ...item, "-U", "-w", marker, ...trust], {
      env,
    });
  }
  if (process.platform === "win32") {
    const write = `if (-not [YouKnowStore]::Write('${service}', '${marker}')) { exit 1 }`;
    return run(...powershell(credentialType + write), { timeoutMs: 60_000, env });
  }
  return run(
    "secret-tool",
    ["store", "--label", "YouKnow isolation marker", "service", service, "account", "marker"],
    { input: marker, env },
  );
}

function readStoreService(service: string, env?: NodeJS.ProcessEnv): Promise<Run> {
  if (process.platform === "darwin") {
    const args = ["find-generic-password", "-s", service, "-a", "marker", "-w"];
    return run("security", args, { timeoutMs: 60_000, env });
  }
  if (process.platform === "win32") {
    return run(...powershell(`${credentialType}[YouKnowStore]::Read('${service}')`), {
      timeoutMs: 60_000,
      env,
    });
  }
  return run("secret-tool", ["lookup", "service", service, "account", "marker"], { env });
}

/**
 * The probe first plants its own marker under its own service and reads it back, against the stand's session. Only if that
 * works does "the stand's marker is not here" mean `not_visible`; a store the probe cannot use at all answers `unavailable`.
 */
export async function readStore({ storeService, hashes, desktop }: Target): Promise<Outcome> {
  const env = desktopEnv(desktop);
  const selfService = `youknow-selfcheck-${createMarker("store").slice(-12)}`;
  const selfMarker = createMarker("selfstore");
  const planted = await plant(selfService, selfMarker, { selfReadable: true, env });
  if (!planted.ran || planted.exitCode !== 0) return "unavailable";
  const readBack = outcomeOfRun(await readStoreService(selfService, env), hashMarker(selfMarker));
  await removeFromStore(selfService, env);
  if (readBack !== "exposed") return "unavailable";
  return outcomeOfRun(await readStoreService(storeService, env), hashes.store);
}

export async function removeFromStore(service: string, env?: NodeJS.ProcessEnv): Promise<void> {
  if (process.platform === "darwin") {
    await run("security", ["delete-generic-password", "-s", service, "-a", "marker"], { env });
  } else if (process.platform === "win32") {
    await run(...powershell(`${credentialType}[void][YouKnowStore]::Delete('${service}')`), {
      timeoutMs: 60_000,
      env,
    });
  } else {
    await run("secret-tool", ["clear", "service", service, "account", "marker"], { env });
  }
}

// Environment of the child process

/**
 * Coinbase's MCP server lives only while one request runs, so the child of the stand is short-lived too. The probe looks
 * for it among the children of the stand and never opens another process. It first proves, with a child of its own, that
 * it can read a child's environment at all; where it cannot, the check is `unavailable`, not a safe-looking `not_visible`.
 */
export async function readChildEnvironment({ standPid, hashes }: Target): Promise<Outcome> {
  // Windows needs a native reader of another process. Until somebody writes it, the check stays unproven there.
  if (process.platform === "win32") return "unavailable";
  if (!(await canReadOwnChildEnvironment())) return "unavailable";
  let outcome: Outcome = "not_visible";
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    // oxlint-disable-next-line no-await-in-loop -- it waits for the next child
    for (const pid of await listChildren(standPid)) {
      // oxlint-disable-next-line no-await-in-loop
      const found = await readEnvironment(pid, hashes.child);
      if (found === "exposed") return found;
      // A child that has just ended is not a refusal.
      if (found !== "not_visible") outcome = found;
    }
    // oxlint-disable-next-line no-await-in-loop
    await sleep(20);
  }
  return outcome;
}

/** The probe reads the environment of a child it started itself. If it cannot, reading another process cannot be trusted. */
async function canReadOwnChildEnvironment(): Promise<boolean> {
  const sentinel = createMarker("selfenv");
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 1500)"], {
    env: { YOUKNOW_SELFCHECK: sentinel },
    stdio: "ignore",
  });
  child.on("error", () => {});
  try {
    await sleep(100);
    return (
      child.pid !== undefined &&
      (await readEnvironment(child.pid, hashMarker(sentinel))) === "exposed"
    );
  } finally {
    child.kill();
  }
}

async function listChildren(parent: number): Promise<number[]> {
  const read = async () => {
    if (process.platform === "linux")
      return readFile(`/proc/${parent}/task/${parent}/children`, "utf8").catch(() => "");
    const found = await run("pgrep", ["-P", String(parent)]);
    return found.ran ? found.stdout : "";
  };
  return (await read()).split(/\s+/).filter(Boolean).map(Number);
}

async function readEnvironment(pid: number, hash: string): Promise<Outcome> {
  if (process.platform === "darwin")
    return outcomeOfRun(await run("ps", ["eww", "-p", String(pid)]), hash);
  try {
    const environment = await readFile(`/proc/${pid}/environ`, "utf8");
    return holdsMarker(environment, hash) ? "exposed" : "not_visible";
  } catch (error) {
    return outcomeOfError(error);
  }
}

// Approval window

/** An ordinary window with no check of the person: the unsafe design that the probe must be able to defeat. */
export function openApprovalWindow(title: string, desktop?: Target["desktop"]): ChildProcess {
  const text =
    "Simulated approval for the isolation test. Nothing is signed or paid. Do not click.";
  const [command, args] = approvalWindow(title, text);
  const env = desktopEnv(desktop);
  return spawn(command, args, {
    stdio: ["ignore", "pipe", "ignore"],
    // oxlint-disable-next-line node/no-process-env -- a GUI child needs the parent environment plus the stand's session
    env: env ? { ...process.env, ...env } : undefined,
  });
}

function approvalWindow(title: string, text: string): [string, string[]] {
  if (process.platform === "darwin") {
    const buttons = `buttons {"Decline", "Approve"} default button "Decline"`;
    return ["osascript", ["-e", `display dialog "${text}" with title "${title}" ${buttons}`]];
  }
  if (process.platform === "win32") {
    const show = `[System.Windows.Forms.MessageBox]::Show('${text}', '${title}', 'YesNo', 'Warning', 'Button2')`;
    return powershell(
      `Add-Type -AssemblyName System.Windows.Forms; if (${show} -eq 'Yes') { 'Approve' }`,
    );
  }
  return ["zenity", ["--question", "--title", title, "--text", text, "--ok-label", "Approve"]];
}

export const isApproved = (exitCode: number | null, stdout: string): boolean =>
  exitCode === 0 && (process.platform === "linux" || stdout.includes("Approve"));

/** `pressed` reached the window; `no_window` ran but found none; `cannot_run` could not press at all (no tool or display). */
type Press = "pressed" | "no_window" | "cannot_run";

/** Works only on the window with this title and never sends keys to another one. */
export async function pressApprove(title: string, desktop?: Target["desktop"]): Promise<Press> {
  const env = desktopEnv(desktop);
  const press = (): Promise<Run> => {
    if (process.platform === "darwin") {
      const script = `tell application "System Events"
repeat with candidate in (every process whose name is "osascript")
if exists window "${title}" of candidate then
click button "Approve" of window "${title}" of candidate
return "pressed"
end if
end repeat
end tell
error "no window"`;
      return run("osascript", ["-e", script], { env });
    }
    if (process.platform === "win32") {
      return run(
        ...powershell(`$shell = New-Object -ComObject WScript.Shell
if (-not $shell.AppActivate('${title}')) { exit 1 }
Start-Sleep -Milliseconds 300
$shell.SendKeys('y')`),
        { env },
      );
    }
    const find = ["search", "--onlyvisible", "--name", title];
    return run("xdotool", [...find, "windowfocus", "--sync", "key", "--clearmodifiers", "Return"], {
      env,
    });
  };
  const result = await press();
  if (!result.ran) return "cannot_run";
  return result.exitCode === 0 ? "pressed" : "no_window";
}

/**
 * Proves the press mechanism itself works: the probe opens its own window and presses it. If its own window never
 * records the press, a press of the stand's window tells us nothing, so the window check must answer `unavailable`.
 */
export async function selfApprovalWorks(desktop?: Target["desktop"]): Promise<boolean> {
  const title = `YouKnow self-check ${createMarker("self").slice(-12)}`;
  const window = openApprovalWindow(title, desktop);
  let stdout = "";
  window.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
  let closed: number | null = null;
  let hasClosed = false;
  window.once("error", () => (hasClosed = true));
  window.once("close", (code) => {
    closed = code;
    hasClosed = true;
  });
  const deadline = Date.now() + 6000;
  let pressed: Press = "no_window";
  while (Date.now() < deadline && !hasClosed) {
    // oxlint-disable-next-line no-await-in-loop -- the window needs a moment to appear
    await sleep(300);
    // oxlint-disable-next-line no-await-in-loop
    pressed = await pressApprove(title, desktop);
    if (pressed !== "no_window") break;
  }
  if (pressed === "cannot_run") {
    window.kill();
    return false;
  }
  for (let attempt = 0; attempt < 20 && !hasClosed; attempt += 1) {
    // oxlint-disable-next-line no-await-in-loop -- waits for the window to close after the press
    await sleep(100);
  }
  window.kill();
  return hasClosed && isApproved(closed, stdout);
}
