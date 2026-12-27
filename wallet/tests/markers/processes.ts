import { type ChildProcess, spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Needle, search } from "./search";

export type Seen = {
  /** Different command lines on the computer while the test ran. */
  commands: number;
  /** The stand-in for the Coinbase CLI was among them. */
  sawCoinbase: boolean;
  inArguments: string[];
  /** Whose environment held a key. Not known on Windows. */
  inEnvironment: string[];
};

const COINBASE = /cdp-cli[\\/]+dist[\\/]+index\.js/;
const nameOf = (command: string) =>
  COINBASE.test(command) ? "Coinbase CLI" : command.slice(0, 80);

/** Looks at the command lines of the whole computer again and again. Every other program of the user can do the same. */
export function watchProcesses(needles: Needle[]): () => Seen {
  const commands = new Set<string>();
  const environments = new Set<string>();
  const inEnvironment = new Set<string>();
  const stop =
    process.platform === "linux" ? watchLinux() : watchWith(process.platform === "win32");

  function watchLinux() {
    const look = () => {
      for (const id of readdirSync("/proc")) {
        if (!/^\d+$/.test(id) || id === String(process.pid)) continue;
        try {
          const read = (file: string) => readFileSync(join("/proc", id, file), "latin1");
          const command = read("cmdline").replaceAll("\0", " ");
          commands.add(command);
          const environment = read("environ");
          if (environments.has(environment)) continue;
          environments.add(environment);
          if (search(Buffer.from(environment, "latin1"), needles).length > 0)
            inEnvironment.add(nameOf(command));
        } catch {
          // Another user, or gone already.
        }
      }
    };
    const timer = setInterval(look, 50);
    return () => clearInterval(timer);
  }

  function watchWith(isWindows: boolean) {
    const powershell = `$ErrorActionPreference = 'SilentlyContinue'
      [Console]::OutputEncoding = [Text.Encoding]::UTF8
      while ($true) {
        Get-CimInstance Win32_Process | ForEach-Object { [Console]::WriteLine($_.CommandLine) }
        Start-Sleep -Milliseconds 100
      }`;
    // With -E also the environment, in the same line.
    const shell =
      "while true; do ps -axwwo command=; echo ---; ps -axwwEo command=; echo ===; sleep 0.1; done";
    const child: ChildProcess = isWindows
      ? spawn("powershell", ["-NoProfile", "-Command", powershell], {
          stdio: ["ignore", "pipe", "ignore"],
        })
      : spawn("/bin/sh", ["-c", shell], { stdio: ["ignore", "pipe", "ignore"] });
    let rest = "";
    let hasEnvironment = false;
    child.stdout?.setEncoding("utf8").on("data", (text: string) => {
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (line === "---") hasEnvironment = true;
        else if (line === "===") hasEnvironment = false;
        else if (!hasEnvironment) commands.add(line);
        else if (!environments.has(line)) {
          environments.add(line);
          if (search(line, needles).length > 0) inEnvironment.add(nameOf(line));
        }
      }
    });
    return () => void child.kill("SIGKILL");
  }

  return () => {
    stop();
    return {
      commands: commands.size,
      sawCoinbase: [...commands].some((command) => COINBASE.test(command)),
      inArguments: [...commands].flatMap((command) =>
        search(command, needles).map((what) => `${what} in ${nameOf(command)}`),
      ),
      inEnvironment: [...inEnvironment],
    };
  };
}
