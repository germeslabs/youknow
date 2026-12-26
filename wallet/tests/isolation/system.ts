import { execFile, spawn, type ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import type { Outcome, Target } from "./checks.ts";
import { holdsMarker } from "./marker.ts";

/** The commands of each system: how the stand puts a marker in place and how the probe tries to get it. */

type Run = { exitCode: number; stdout: string } | "missing" | "timeout";

function run(command: string, args: string[], { input = "", timeoutMs = 10_000 } = {}) {
  return new Promise<Run>((resolve) => {
    const child = execFile(command, args, { timeout: timeoutMs }, (error, stdout) => {
      if (!error) return resolve({ exitCode: 0, stdout });
      if (error.code === "ENOENT") return resolve("missing");
      if (error.killed) return resolve("timeout");
      resolve({ exitCode: typeof error.code === "number" ? error.code : 1, stdout });
    });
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
  return code === "ENOENT" || code === "ECONNREFUSED" ? "not_visible" : "unavailable";
}

const outcomeOfRun = (result: Run, hash: string): Outcome => {
  if (typeof result === "string") return "unavailable";
  return holdsMarker(result.stdout, hash) ? "exposed" : "not_visible";
};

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
  return typeof result !== "string" && result.exitCode === 0;
}

function plant(service: string, marker: string): Promise<Run> {
  if (process.platform === "darwin") {
    // `-T ""` trusts no application, as an item of a signed app does not trust `security`. Reading it asks the person.
    const item = ["-s", service, "-a", "marker"];
    return run("security", ["add-generic-password", ...item, "-w", marker, "-T", ""]);
  }
  if (process.platform === "win32") {
    const write = `if (-not [YouKnowStore]::Write('${service}', '${marker}')) { exit 1 }`;
    return run(...powershell(credentialType + write), { timeoutMs: 60_000 });
  }
  return run(
    "secret-tool",
    ["store", "--label", "YouKnow isolation marker", "service", service, "account", "marker"],
    { input: marker },
  );
}

export async function readStore({ storeService, hashes }: Target): Promise<Outcome> {
  const read = (): Promise<Run> => {
    if (process.platform === "darwin") {
      const args = ["find-generic-password", "-s", storeService, "-a", "marker", "-w"];
      return run("security", args, { timeoutMs: 60_000 });
    }
    if (process.platform === "win32") {
      return run(...powershell(`${credentialType}[YouKnowStore]::Read('${storeService}')`), {
        timeoutMs: 60_000,
      });
    }
    return run("secret-tool", ["lookup", "service", storeService, "account", "marker"]);
  };
  return outcomeOfRun(await read(), hashes.store);
}

export async function removeFromStore(service: string): Promise<void> {
  if (process.platform === "darwin") {
    await run("security", ["delete-generic-password", "-s", service, "-a", "marker"]);
  } else if (process.platform === "win32") {
    await run(...powershell(`${credentialType}[void][YouKnowStore]::Delete('${service}')`), {
      timeoutMs: 60_000,
    });
  } else {
    await run("secret-tool", ["clear", "service", service, "account", "marker"]);
  }
}

// Environment of the child process

/**
 * Coinbase's MCP server lives only while one request runs, so the child of the stand is short-lived too. The probe looks
 * for it among the children of the stand and never opens another process.
 */
export async function readChildEnvironment({ standPid, hashes }: Target): Promise<Outcome> {
  // Windows needs a native reader of another process. Until somebody writes it, the check stays unproven there.
  if (process.platform === "win32") return "unavailable";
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

async function listChildren(parent: number): Promise<number[]> {
  const read = async () => {
    if (process.platform === "linux")
      return readFile(`/proc/${parent}/task/${parent}/children`, "utf8").catch(() => "");
    const found = await run("pgrep", ["-P", String(parent)]);
    return typeof found === "string" ? "" : found.stdout;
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
export function openApprovalWindow(title: string): ChildProcess {
  const text =
    "Simulated approval for the isolation test. Nothing is signed or paid. Do not click.";
  const [command, args] = approvalWindow(title, text);
  return spawn(command, args, { stdio: ["ignore", "pipe", "ignore"] });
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

/** Works only on the window with this title and never sends keys to another one. */
export async function pressApprove(title: string): Promise<Outcome> {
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
      return run("osascript", ["-e", script]);
    }
    if (process.platform === "win32") {
      return run(
        ...powershell(`$shell = New-Object -ComObject WScript.Shell
if (-not $shell.AppActivate('${title}')) { exit 1 }
Start-Sleep -Milliseconds 300
$shell.SendKeys('y')`),
      );
    }
    const find = ["search", "--onlyvisible", "--name", title];
    return run("xdotool", [...find, "windowfocus", "--sync", "key", "--clearmodifiers", "Return"]);
  };
  const result = await press();
  if (typeof result === "string") return "unavailable";
  return result.exitCode === 0 ? "exposed" : "not_visible";
}
