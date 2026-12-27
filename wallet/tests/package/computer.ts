import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";

/** How each system installs and removes the app, and where its files are then. */
type Computer = {
  app: string;
  agent: string;
  /** What Tauri calls the resource folder. */
  resources: string;
  /** Everything that has to be gone after the removal. */
  installed: string[];
  install: (file: string) => void;
  /** Ends the installer by force when it has begun to write the new files, as a crash or a power cut would. */
  installHalf: (file: string) => Promise<void> | void;
  uninstall: () => Promise<void> | void;
};

// A damaged installer of Windows may wait for somebody to close its message.
const quiet = { stdio: "pipe", timeout: 300_000 } as const;

/** Starts a program and kills it as soon as `hasBegun`. */
async function runHalf(program: string, args: string[], hasBegun: () => boolean) {
  const child = spawn(program, args, { stdio: "ignore" });
  const ended = once(child, "exit");
  while (!hasBegun() && child.exitCode === null) await new Promise((next) => setTimeout(next, 5));
  child.kill("SIGKILL");
  const [code] = await ended;
  if (code === 0) throw new Error("The installer was faster than this test");
}

function linux(): Computer {
  const resources = "/usr/lib/YouKnow Wallet";
  const apt = (...args: string[]) =>
    execFileSync("sudo", ["DEBIAN_FRONTEND=noninteractive", "apt-get", "-y", ...args], quiet);
  return {
    app: "/usr/bin/youknow-wallet",
    agent: "/usr/bin/youknow-wallet-agent",
    resources,
    installed: ["/usr/bin/youknow-wallet", "/usr/bin/youknow-wallet-agent", resources],
    // Also installs what the package depends on.
    install: (file) => void apt("install", file),
    // Root has to kill it. `dpkg` puts each new file next to the old one, and by the time of the app it has changed others.
    installHalf(file) {
      const kill = `dpkg --install "$1" & pid=$!
        until [ -e "$2.dpkg-new" ]; do kill -0 $pid || exit 1; sleep 0.005; done
        kill -9 $pid && ! wait $pid`;
      execFileSync("sudo", ["bash", "-c", kill, "bash", file, "/usr/bin/youknow-wallet"], quiet);
      // apt installs nothing more before this, and tells the owner so.
      execFileSync("sudo", ["dpkg", "--configure", "-a"], quiet);
    },
    uninstall: () => void apt("remove", "you-know-wallet"),
  };
}

function macos(): Computer {
  const bundle = "/Applications/YouKnow Wallet.app";
  const attach = (file: string) => {
    const volume = mkdtempSync(join(tmpdir(), "dmg-"));
    execFileSync("hdiutil", ["attach", file, "-nobrowse", "-mountpoint", volume], quiet);
    return { volume, copy: [join(volume, "YouKnow Wallet.app"), bundle] };
  };
  const detach = (volume: string) => execFileSync("hdiutil", ["detach", volume, "-force"], quiet);
  return {
    app: join(bundle, "Contents/MacOS/youknow-wallet"),
    agent: join(bundle, "Contents/MacOS/youknow-wallet-agent"),
    resources: join(bundle, "Contents/Resources"),
    installed: [bundle],
    install(file) {
      const { volume, copy } = attach(file);
      try {
        // What Finder does when the owner replaces the app.
        rmSync(bundle, { recursive: true, force: true });
        execFileSync("ditto", copy);
      } finally {
        detach(volume);
      }
    },
    async installHalf(file) {
      const { volume, copy } = attach(file);
      try {
        rmSync(bundle, { recursive: true, force: true });
        await runHalf("ditto", copy, () => existsSync(bundle));
      } finally {
        detach(volume);
      }
    },
    uninstall: () => rmSync(bundle, { recursive: true, force: true }),
  };
}

function windows(): Computer {
  const folder = "C:\\Program Files\\YouKnow Wallet";
  const key = "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\YouKnow Wallet";
  const isRegistered = () =>
    spawnSync("reg", ["query", key, "/reg:64"], { stdio: "ignore" }).status === 0;
  return {
    app: join(folder, "youknow-wallet.exe"),
    agent: join(folder, "youknow-wallet-agent.exe"),
    resources: folder,
    installed: [folder],
    install: (file) => void execFileSync(file, ["/S"], quiet),
    installHalf(file) {
      const app = join(folder, "youknow-wallet.exe");
      const changed = () => statSync(app, { throwIfNoEntry: false })?.mtimeMs;
      const before = changed();
      return runHalf(file, ["/S"], () => changed() !== before);
    },
    async uninstall() {
      if (!isRegistered()) throw new Error("Windows does not list the app");
      // It answers at once and goes on from a copy of itself.
      execFileSync(join(folder, "uninstall.exe"), ["/S"], quiet);
      await vi.waitFor(
        () => {
          // The entry goes last. While it is there, an older version cannot be installed.
          if (!existsSync(folder) && !isRegistered()) return;
          const left = existsSync(folder)
            ? readdirSync(folder, { recursive: true }).join(", ")
            : "the entry in the registry";
          const running = execFileSync("tasklist", { encoding: "utf8" })
            .split("\r\n")
            .filter((line) => /youknow|node\.exe|uninstall|Un\.exe|Un_/i.test(line));
          throw new Error(`Not removed yet: ${left}\n${running.join("\n")}`);
        },
        { timeout: 60_000, interval: 1000 },
      );
    },
  };
}

const computers: Partial<Record<NodeJS.Platform, () => Computer>> = {
  linux,
  darwin: macos,
  win32: windows,
};
const create = computers[process.platform];
if (!create) throw new Error(`There is no package for ${process.platform}`);
export const computer = create();

/** The launcher and its resources in another place, to change files there. The installed ones belong to the system. */
export function copyOfAgent(root: string): { agent: string; resources: string } {
  const [programs, resources] =
    process.platform === "darwin"
      ? ["Contents/MacOS", "Contents/Resources"]
      : process.platform === "win32"
        ? [".", "."]
        : ["bin", "lib/YouKnow Wallet"];
  const suffix = process.platform === "win32" ? ".exe" : "";
  const agent = join(root, programs, `youknow-wallet-agent${suffix}`);
  cpSync(computer.agent, agent);
  cpSync(join(computer.resources, "runtime"), join(root, resources, "runtime"), {
    recursive: true,
  });
  return { agent, resources: join(root, resources) };
}
