import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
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
  uninstall: () => Promise<void> | void;
};

const quiet = { stdio: "pipe" } as const;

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
    uninstall: () => void apt("remove", "you-know-wallet"),
  };
}

function macos(): Computer {
  const bundle = "/Applications/YouKnow Wallet.app";
  return {
    app: join(bundle, "Contents/MacOS/youknow-wallet"),
    agent: join(bundle, "Contents/MacOS/youknow-wallet-agent"),
    resources: join(bundle, "Contents/Resources"),
    installed: [bundle],
    install(file) {
      const volume = mkdtempSync(join(tmpdir(), "dmg-"));
      execFileSync("hdiutil", ["attach", file, "-nobrowse", "-mountpoint", volume], quiet);
      try {
        // What Finder does when the owner replaces the app.
        rmSync(bundle, { recursive: true, force: true });
        execFileSync("ditto", [join(volume, "YouKnow Wallet.app"), bundle]);
      } finally {
        execFileSync("hdiutil", ["detach", volume, "-force"], quiet);
      }
    },
    uninstall: () => rmSync(bundle, { recursive: true, force: true }),
  };
}

function windows(): Computer {
  const folder = "C:\\Program Files\\YouKnow Wallet";
  return {
    app: join(folder, "youknow-wallet.exe"),
    agent: join(folder, "youknow-wallet-agent.exe"),
    resources: folder,
    installed: [folder],
    install: (file) => void execFileSync(file, ["/S"], quiet),
    async uninstall() {
      // It answers at once and goes on from a copy of itself.
      execFileSync(join(folder, "uninstall.exe"), ["/S"], quiet);
      await vi.waitFor(
        () => {
          if (!existsSync(folder)) return;
          const left = readdirSync(folder, { recursive: true }).join(", ");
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
  for (const folder of ["runtime", "coinbase"])
    cpSync(join(computer.resources, folder), join(root, resources, folder), { recursive: true });
  return { agent, resources: join(root, resources) };
}
