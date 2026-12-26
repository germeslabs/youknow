import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Whether `@coinbase/cdp-cli` has a login of its own on this computer. The CLI looks for a missing Wallet Secret in the
 * credential store whatever its settings folder is, so such a login is a second way to sign that the wallet cannot see.
 * Names are from version 2.0.182. This asks only whether something is there and never reads or prints a secret.
 */
export const CDP_CLI_SERVICE = "cdp-cli";

/** The answer of a command, or `undefined` when it could not run at all. */
export type Ask = (
  command: string,
  args: string[],
) => Promise<{ exitCode: number; stdout: string } | undefined>;

const ask: Ask = (command, args) =>
  new Promise((resolve) => {
    execFile(command, args, { timeout: 20_000 }, (error, stdout) => {
      if (!error) return resolve({ exitCode: 0, stdout });
      resolve(typeof error.code === "number" ? { exitCode: error.code, stdout } : undefined);
    });
  });

export async function findOtherLogin(
  { platform, home, run }: { platform: NodeJS.Platform; home: string; run: Ask } = {
    platform: process.platform,
    home: homedir(),
    run: ask,
  },
): Promise<"absent" | "present" | "unknown"> {
  const settings =
    platform === "win32"
      ? join(home, "AppData", "Roaming", "cdp", "config.json")
      : join(home, ".config", "cdp", "config.json");
  const hasSettings = await access(settings).then(
    () => true,
    () => false,
  );
  if (hasSettings) return "present";
  return isInStore(platform, run);
}

async function isInStore(platform: NodeJS.Platform, run: Ask) {
  if (platform === "darwin") {
    // Without `-w` and `-g` it shows the attributes alone. 44 is errSecItemNotFound.
    const found = await run("/usr/bin/security", ["find-generic-password", "-s", CDP_CLI_SERVICE]);
    if (found?.exitCode === 0) return "present";
    return found?.exitCode === 44 ? "absent" : "unknown";
  }
  if (platform === "win32") {
    // The list has names and no secrets. An empty one is still a list, so only a failure is unknown.
    const found = await run("cmdkey.exe", ["/list"]);
    if (found?.exitCode !== 0) return "unknown";
    return found.stdout.includes(CDP_CLI_SERVICE) ? "present" : "absent";
  }
  // `secret-tool search` would print the secrets. This call returns only the paths of the items.
  const search = "org.freedesktop.Secret.Service.SearchItems";
  const store = ["--dest", "org.freedesktop.secrets", "--object-path", "/org/freedesktop/secrets"];
  const wanted = `{'service': '${CDP_CLI_SERVICE}'}`;
  const found = await run("gdbus", ["call", "--session", ...store, "--method", search, wanted]);
  if (found?.exitCode !== 0) return "unknown";
  return found.stdout.includes("/org/freedesktop/secrets/") ? "present" : "absent";
}
