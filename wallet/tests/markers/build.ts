import { execFileSync } from "node:child_process";
import { cpSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

/**
 * `pnpm desktop:markers` builds the app that takes made-up keys, for `markers.test.ts`. It has its own folder, name and
 * identifier, and no installer is made of it.
 */
const wallet = join(import.meta.dirname, "../..");
const desktop = join(wallet, "desktop");
// oxlint-disable-next-line node/no-process-env -- the compilers need the environment of the developer
const env = { ...process.env, CARGO_TARGET_DIR: join(desktop, "target/markers") };
const run = (command: string, args: string[], cwd = wallet) =>
  execFileSync(command, args, { cwd, env, stdio: "inherit" });

const changes = {
  productName: "YouKnow Wallet Test Build",
  mainBinaryName: "youknow-wallet-markers",
  identifier: "markets.youknow.wallet.markers",
};
run(process.execPath, [
  join(wallet, "node_modules/@tauri-apps/cli/tauri.js"),
  "build",
  "--no-bundle",
  "--features",
  "markers",
  "--config",
  JSON.stringify(changes),
  "--",
  "--locked",
]);
// The page "Agents" looks for it next to the app.
run("cargo", ["build", "--locked", "--release", "-p", "youknow-wallet-agent"], desktop);
// Only a packed app has it, and without it no client can be connected. The app of this build never starts it.
cpSync(
  join(wallet, "node_modules/@coinbase/cdp-cli/dist/index.js"),
  join(desktop, "target/markers/release/runtime/cdp-cli/dist/index.js"),
);
