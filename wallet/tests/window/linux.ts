import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Desktop } from "./desktop";

/**
 * Needs a screen, a session bus and the packages at-spi2-core, python3-gi, gir1.2-atspi-2.0, openbox, wmctrl and imagemagick.
 * On a server: `xvfb-run -a dbus-run-session -- pnpm test:window`.
 */
const run = promisify(execFile);
const script = fileURLToPath(new URL("linux.py", import.meta.url));
const atspi = async (...args: string[]) =>
  (await run("python3", ["-I", script, ...args], { timeout: 30_000 })).stdout.trim();

// The screen of a server has no window manager, and without one a window has no title and cannot be closed.
await run("wmctrl", ["-m"]).catch(() => {
  spawn("openbox", { stdio: "ignore", detached: true }).unref();
});

export const linux: Desktop = {
  texts: (pid) => atspi("texts", String(pid)),
  async press(pid, name) {
    await atspi("press", String(pid), name);
  },
  async screenshot(file) {
    await run("import", ["-window", "root", file]);
  },
};
