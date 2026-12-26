import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

/**
 * Puts what the app starts next to it: the wallet service and the Node that runs this script. Tauri takes the folder into
 * the app, so a user needs no Node of their own. An installer replaces this Node with a verified one, see ticket W18.
 */
const root = join(import.meta.dirname, "..");
const runtime = join(root, "desktop/src-tauri/runtime");
const node = join(runtime, process.platform === "win32" ? "node.exe" : "node");

if (!process.version.startsWith("v26.")) throw new Error("The wallet service needs Node 26");
mkdirSync(runtime, { recursive: true });
copyFileSync(join(root, "dist/service.js"), join(runtime, "service.js"));
// Over 100 MB, so only when it is another one. An app that is running keeps the file busy.
const wanted = statSync(process.execPath);
const found = existsSync(node) ? statSync(node) : undefined;
if (found?.size !== wanted.size || found.mtimeMs < wanted.mtimeMs)
  copyFileSync(process.execPath, node);
