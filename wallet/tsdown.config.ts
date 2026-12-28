import { defineConfig } from "tsdown";
import { boundaryPlugin, type Target, targets } from "./tooling/boundaries.ts";
import { moduleListPlugin } from "./tooling/bundled-modules.ts";

/**
 * One separate build for each program, so that nothing is shared between them by accident. The page of the window is built
 * with the desktop app and uses the same plugin. Every dependency is bundled: the installed app has no node_modules.
 */
const program = (entry: Record<string, string>, target: Target) => ({
  entry,
  platform: "node" as const,
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  // The builds run side by side, and one must not delete the file of the other.
  clean: false,
  deps: { alwaysBundle: [/.*/], onlyBundle: false as const },
  plugins: [
    boundaryPlugin(import.meta.dirname, target),
    moduleListPlugin(import.meta.dirname, target.name),
  ],
});

export default defineConfig([
  program({ agent: "src/server/main.ts" }, targets.agent),
  program({ service: "src/wallet/service/main.ts" }, targets.service),
]);
