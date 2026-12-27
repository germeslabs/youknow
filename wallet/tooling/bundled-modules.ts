import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * For tsdown and Vite: writes the files that got into a program to `dist/modules/<name>.json`. The licenses of an installer
 * are collected from these lists, see `desktop/packaging/licenses.ts`.
 */
export const moduleListPlugin = (packageRoot: string, name: string) => ({
  name: `youknow-modules-${name}`,
  generateBundle(_: unknown, bundle: Record<string, { type: string; moduleIds?: string[] }>) {
    const files = Object.values(bundle)
      .flatMap(({ moduleIds }) => moduleIds ?? [])
      // Virtual modules of the bundler begin with a zero byte.
      .filter((id) => !id.startsWith("\0"))
      .map((id) => relative(packageRoot, id.split("?")[0] ?? id).replaceAll("\\", "/"));
    const folder = join(packageRoot, "dist/modules");
    mkdirSync(folder, { recursive: true });
    const list = [...new Set(files)].toSorted();
    writeFileSync(join(folder, `${name}.json`), `${JSON.stringify(list, undefined, 2)}\n`);
  },
});
