import { defineConfig } from "tsdown";

/** One file with every dependency inside, so the image needs no node_modules. */
export default defineConfig({
  entry: "src/main.ts",
  platform: "node",
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  deps: { alwaysBundle: [/.*/], onlyBundle: false },
});
