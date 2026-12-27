import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { wordsOfTestBuild } from "./test-builds.ts";
import nodeRelease from "./node.json" with { type: "json" };

/**
 * `pnpm --filter @youknow/wallet desktop:package [--version 1.2.3]` makes the installer for the system that it runs on, in
 * `desktop/target/candidate/`. Nothing is published, and no signing key is used.
 */
const targets = {
  "linux-x64": { rust: "x86_64-unknown-linux-gnu", bundles: "deb", output: ["deb"] },
  "darwin-arm64": { rust: "aarch64-apple-darwin", bundles: "app,dmg", output: ["dmg"] },
  "darwin-x64": { rust: "x86_64-apple-darwin", bundles: "app,dmg", output: ["dmg"] },
  "win32-x64": { rust: "x86_64-pc-windows-msvc", bundles: "nsis", output: ["nsis"] },
};
const name = `${process.platform}-${process.arch}`;
if (!(name in targets)) throw new Error(`There is no package for ${name}`);
const system = name as keyof typeof targets;
const target = targets[system];
const isWindows = process.platform === "win32";
const suffix = isWindows ? ".exe" : "";

const { values } = parseArgs({ options: { version: { type: "string", default: "0.0.0" } } });
// Three numbers only: a Debian package takes `1.0.0-rc.1` for newer than `1.0.0`.
if (!/^\d+\.\d+\.\d+$/.test(values.version)) throw new Error("The version has to be like 1.2.3");

const wallet = fileURLToPath(new URL("../../", import.meta.url));
const repository = join(wallet, "..");
const desktop = join(wallet, "desktop");
const build = join(desktop, "target");
const staged = join(build, "package");
const runtime = join(staged, "runtime");
const coinbase = join(runtime, "cdp-cli");
const candidate = join(build, "candidate");

const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

function run(command: string, args: string[], cwd = wallet, env: Record<string, string> = {}) {
  // oxlint-disable-next-line node/no-process-env -- the compilers need the environment of the developer
  execFileSync(command, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
}
/** A tool of the workspace, started without a shell: on Windows the names in `.bin` are scripts for one. */
const tool = (script: string, args: string[], env?: Record<string, string>) =>
  run(process.execPath, [join(wallet, "node_modules", script), ...args], wallet, env);

/** Node as nodejs.org published it. On Windows it keeps the signature of its makers. */
async function addNode() {
  const { file, sha256: expected } = nodeRelease.archives[system];
  const archive = join(build, "downloads", file);
  if (!existsSync(archive) || sha256(archive) !== expected) {
    const response = await fetch(`https://nodejs.org/dist/v${nodeRelease.version}/${file}`);
    if (!response.ok) throw new Error(`nodejs.org answered ${response.status} for ${file}`);
    mkdirSync(dirname(archive), { recursive: true });
    writeFileSync(archive, new Uint8Array(await response.arrayBuffer()));
    const actual = sha256(archive);
    if (actual !== expected) {
      rmSync(archive);
      throw new Error(`${file} has the hash ${actual} instead of ${expected}`);
    }
  }
  const unpacked = join(build, "downloads", "unpacked");
  rmSync(unpacked, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });
  const folder = file.replace(/\.(tar\.xz|zip)$/, "");
  const program = isWindows ? "node.exe" : "bin/node";
  // The tar of Windows itself also reads zip files, the one of Git does not.
  const tar = isWindows ? "C:\\Windows\\System32\\tar.exe" : "tar";
  run(tar, ["-xf", archive, "-C", unpacked, `${folder}/${program}`, `${folder}/LICENSE`]);
  copyFileSync(join(unpacked, folder, program), join(runtime, `node${suffix}`));
  if (process.platform === "darwin") signNode(join(runtime, "node"));
  copyFileSync(join(unpacked, folder, "LICENSE"), join(runtime, "NODE-LICENSE.txt"));
}

/**
 * The makers of Node let a debugger read its memory and let variables load other libraries into it. Our copy handles a
 * credential, so it gets a new signature with nothing but the compiler of JavaScript. `-` is no identity: a release needs
 * our Developer ID here.
 */
function signNode(program: string) {
  const allowed = join(desktop, "packaging/node-entitlements.plist");
  const options = ["--force", "--options", "runtime", "--entitlements", allowed];
  run("codesign", ["--sign", "-", ...options, program]);
}

/** The two programs, without the source maps that name the files of the developer. */
function addPrograms() {
  tool("tsdown/dist/run.mjs", []);
  for (const file of ["agent.js", "service.js"]) {
    const code = readFileSync(join(wallet, "dist", file), "utf8");
    writeFileSync(join(runtime, file), code.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n"));
  }
  // Node looks for the kind of a `.js` file here, and nowhere above this folder.
  writeFileSync(join(runtime, "package.json"), '{ "type": "module" }\n');
}

/**
 * The Coinbase CLI in the version of `package.json`. pnpm compared it with the hash in `pnpm-lock.yaml`. Only the files that
 * `cdp mcp` loads, see W09: the app compares them again before every start.
 */
function addCoinbase() {
  const from = join(wallet, "node_modules/@coinbase/cdp-cli");
  mkdirSync(join(coinbase, "dist"), { recursive: true });
  for (const file of [
    "package.json",
    "LICENSE",
    "dist/index.js",
    "dist/spec.json",
    "dist/version.txt",
  ])
    copyFileSync(join(from, file), join(coinbase, file));
  return (JSON.parse(readFileSync(join(from, "package.json"), "utf8")) as { version: string })
    .version;
}

/** The compiled programs name the source files of a panic. Without this they would show the folders of the developer. */
// oxlint-disable-next-line node/no-process-env -- where Cargo keeps the sources
const cargoHome = process.env["CARGO_HOME"] ?? join(homedir(), ".cargo");
const rustFlags = [
  `--remap-path-prefix=${cargoHome}=cargo`,
  `--remap-path-prefix=${repository}=youknow`,
];
const cargo = (flags: string[]) => ({
  CARGO_ENCODED_RUSTFLAGS: flags.join("\u001f"),
  CARGO_PROFILE_RELEASE_STRIP: "symbols",
});

function addLauncher() {
  const crate = "youknow-wallet-agent";
  // A new Windows has no Visual C++ runtime. Tauri links it into the app in its own way.
  const flags = isWindows ? [...rustFlags, "-Ctarget-feature=+crt-static"] : rustFlags;
  const folder = join(build, "launcher");
  run("cargo", ["build", "--locked", "--release", "-p", crate, "--target-dir", folder], desktop, {
    ...cargo(flags),
  });
  // Tauri expects the name of the target at the end and removes it.
  const packed = join(staged, `${crate}-${target.rust}${suffix}`);
  copyFileSync(join(folder, "release", `${crate}${suffix}`), packed);
}

rmSync(staged, { recursive: true, force: true });
rmSync(candidate, { recursive: true, force: true });
rmSync(join(build, "release/bundle"), { recursive: true, force: true });
mkdirSync(runtime, { recursive: true });
mkdirSync(candidate, { recursive: true });

await addNode();
addPrograms();
const coinbaseVersion = addCoinbase();
addLauncher();
const settings = join(desktop, "packaging/tauri.package.json");
const version = JSON.stringify({ version: values.version });
const configs = ["--config", settings, "--config", version];
const tauri = "@tauri-apps/cli/tauri.js";
/** Without a feature: those are for tests, and one of them takes keys. */
const compile = (...options: string[]) =>
  tool(tauri, ["build", ...options, ...configs, "--", "--locked"], cargo(rustFlags));
if (process.platform === "darwin") {
  compile("--no-bundle");
  bundleOnMac();
} else compile("--bundles", target.bundles);

/**
 * The disk image is mounted while it is filled. A scanner of macOS sometimes looks into it at that moment, and then it
 * cannot be ejected: "Resource busy". A new image a little later works, and nothing has to be compiled again.
 */
function bundleOnMac(attempts = 3): void {
  try {
    tool(tauri, ["bundle", "--bundles", target.bundles, ...configs]);
  } catch (error) {
    if (attempts <= 1) throw error;
    process.stderr.write("The disk image could not be made. Trying again in 20 seconds.\n");
    rmSync(join(build, "release/bundle"), { recursive: true, force: true });
    run("sleep", ["20"]);
    bundleOnMac(attempts - 1);
  }
}

const found = wordsOfTestBuild(join(build, "release", `youknow-wallet${suffix}`));
if (found.length > 0) throw new Error(`This is a build for tests: ${found.join(", ")}`);

const installers = target.output.flatMap((kind) => {
  const folder = join(build, "release/bundle", kind);
  return readdirSync(folder)
    .filter((file) => /\.(deb|dmg|exe)$/.test(file))
    .map((file) => join(folder, file));
});
if (installers.length !== 1) throw new Error(`Expected one installer, found ${installers.length}`);
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: wallet, encoding: "utf8" }).trim();
const [installer = ""] = installers;
const file = `youknow-wallet-${values.version}-${system}${extname(installer)}`;
copyFileSync(installer, join(candidate, file));
writeFileSync(
  join(candidate, `candidate-${system}.json`),
  `${JSON.stringify(
    {
      file,
      bytes: statSync(installer).size,
      sha256: sha256(installer),
      version: values.version,
      commit: git("rev-parse", "HEAD"),
      hasLocalChanges: git("status", "--porcelain") !== "",
      target: target.rust,
      node: nodeRelease.version,
      coinbaseCli: coinbaseVersion,
      // Neither a Developer ID nor a Windows certificate. On macOS only the ad-hoc signature that Apple silicon needs.
      isSigned: false,
    },
    undefined,
    2,
  )}\n`,
);
process.stdout.write(`${readFileSync(join(candidate, `candidate-${system}.json`), "utf8")}`);
