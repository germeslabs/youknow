import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

/** Lets Node run the sources without a build: `#/` is `src/`, and an import may leave out `.ts` and `/index.ts`. */
registerHooks({
  resolve: (specifier, context, next) => {
    const isOurs = specifier.startsWith("#/") || specifier.startsWith(".");
    if (!isOurs || context.parentURL?.includes("/node_modules/")) return next(specifier, context);
    const base = specifier.startsWith("#/")
      ? new URL(`../../src/${specifier.slice(2)}`, import.meta.url)
      : new URL(specifier, context.parentURL);
    const file = [`${base.href}.ts`, `${base.href}/index.ts`].find((url) =>
      existsSync(fileURLToPath(url)),
    );
    return next(file ?? specifier, context);
  },
});
