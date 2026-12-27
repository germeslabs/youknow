import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { boundaryPlugin, targets } from "../tooling/boundaries.ts";
import { moduleListPlugin } from "../tooling/bundled-modules.ts";

const wallet = resolve(import.meta.dirname, "..");

/** The page of the window. The app carries the finished files, so nothing is loaded from the network. */
export default defineConfig({
  root: resolve(import.meta.dirname, "src"),
  resolve: { alias: { "#": resolve(import.meta.dirname, "../src") } },
  // Tauri expects this port. The boundary is checked in the finished files, the same way as for the agent.
  server: { port: 5183, strictPort: true },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
    // The content security policy allows no `data:` address.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
  plugins: [
    react(),
    boundaryPlugin(wallet, targets.webview),
    moduleListPlugin(wallet, targets.webview.name),
  ],
});
