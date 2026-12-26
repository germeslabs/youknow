import { defineConfig } from "tsdown";
import { boundaryPlugin, targets } from "./tooling/boundaries.ts";

/**
 * One program for each target, so that nothing is shared between them by accident. The page of the window is built with
 * the desktop app and uses the same plugin. Every dependency is bundled: the installed app has no node_modules.
 */
export default defineConfig({
  entry: { agent: "src/server/main.ts" },
  platform: "node",
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  deps: { alwaysBundle: [/.*/], onlyBundle: false },
  plugins: [boundaryPlugin(import.meta.dirname, targets.agent)],
});
