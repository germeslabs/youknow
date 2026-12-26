import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { done, failed, type Outcome } from "./outcome";

/**
 * One exact build of `@coinbase/cdp-cli`, shipped with the desktop app. It is never downloaded at run time. `files` are
 * all the files that `cdp mcp` loads. Skills and the install script of the package are not used.
 */
export type CdpRelease = {
  version: string;
  /** Of the archive in the npm registry, for the build that bundles it. */
  integrity: string;
  files: Readonly<Record<string, string>>;
};

export const cdpRelease: CdpRelease = {
  version: "2.0.182",
  integrity:
    "sha512-w7eO8LqzQxRKBUIwf/WBPAPk94/rOztyWh4eNSmenejKIJl3x5zYe1ndV59/TzQMiDWy6XK3LUwsdaZ4fMobeQ==",
  files: {
    "package.json": "a85006ed87362d33722c5f51bb04ed66499895c13cd9a2d131f8009ebe6b16a5",
    "dist/index.js": "3aba2cba25b16ef38f14b0a52ff3b11bad27daa2d17114be6be5dc69dbb9a897",
    "dist/spec.json": "9553f0fe4412bedc9673d93f2ebcecd4bac461aa010b95be6d7a3aecd5b23ab5",
    "dist/version.txt": "26623d747ac8aaec1386eb681011f5ad47744529e0aa3555ff1095762714a620",
  },
};

/** The CLI is told to keep its settings here. The folder must not exist: then there is no profile, URL or history. */
export const NO_CONFIG = "no-config";

/**
 * Checked before every start. It does not protect from a process that can write into the installed app: the installer has
 * to keep this folder out of its reach.
 */
export async function verifyRelease(
  packageFolder: string,
  release: CdpRelease,
): Promise<Outcome<string>> {
  if (!isAbsolute(packageFolder)) return failed("artifact_mismatch");
  try {
    const folder = await realpath(packageFolder);
    for (const [name, expected] of Object.entries(release.files)) {
      const path = join(folder, name);
      if (!(await lstat(path)).isFile()) return failed("artifact_mismatch");
      const actual = createHash("sha256")
        .update(await readFile(path))
        .digest("hex");
      if (actual !== expected) return failed("artifact_mismatch");
    }
    return (await isMissing(join(folder, NO_CONFIG))) ? done(folder) : failed("artifact_mismatch");
  } catch {
    return failed("artifact_mismatch");
  }
}

const isMissing = (path: string) =>
  lstat(path).then(
    () => false,
    (error: NodeJS.ErrnoException) => error.code === "ENOENT",
  );
