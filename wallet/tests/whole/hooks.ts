import { registerHooks } from "node:module";
import "../recovery/resolve-hook.ts";

/** The lists of `shared` are imported without an attribute, as a bundler allows it. */
registerHooks({
  resolve: (specifier, context, next) => {
    const found = next(specifier, context);
    return found.url.endsWith(".json") ? { ...found, importAttributes: { type: "json" } } : found;
  },
});
