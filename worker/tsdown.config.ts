import { defineConfig } from "tsdown";

/** Every dependency is bundled into dist/, so the image needs no node_modules. */
export default defineConfig({
  entry: ["src/main.ts", "src/commands.ts"],
  platform: "node",
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  deps: { alwaysBundle: [/.*/], onlyBundle: false },
});
