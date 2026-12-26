import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

/**
 * What each program may be made of. A list of what is allowed, not of what is forbidden: a new privileged folder is then
 * out of reach of the untrusted ones from its first day. Adding a line here is a security decision.
 */
export type Target = {
  name: string;
  /** Every source file in these folders is checked, also one that nothing imports yet. */
  roots: readonly string[];
  /** Files and folders of the package, relative to it. */
  folders: readonly string[];
  /** Parts of `folders` that are out of reach after all. */
  except: readonly string[];
  /** Exact entry points. A subpath needs its own line: `@modelcontextprotocol/client/stdio` starts processes. */
  packages: readonly string[];
  builtins: readonly string[];
};

const publicFolders = ["src/contracts/public", "src/ipc", "src/config"];

export const targets = {
  /** The stdio server, in the hands of the agent client. No files, no child processes, no module loading. */
  agent: {
    name: "agent",
    roots: ["src/server", "src/tools", "src/market/public", ...publicFolders],
    folders: ["src/server", "src/tools", "src/market/public", ...publicFolders],
    except: ["src/ipc/host"],
    packages: [
      "@modelcontextprotocol/client",
      "@modelcontextprotocol/server",
      "@modelcontextprotocol/server/stdio",
      "@youknow/shared",
      "zod",
    ],
    builtins: [
      "net",
      "process",
      "timers",
      "timers/promises",
      "crypto",
      "stream",
      "os",
      "path",
      "url",
    ],
  },
  /** The page in the Tauri window. It has no connection to the service except the commands of Tauri. */
  webview: {
    name: "webview",
    roots: ["desktop/src"],
    folders: ["desktop/src", "src/contracts/public"],
    except: [],
    packages: ["react", "react-dom/client", "@tauri-apps/api/core", "@tauri-apps/api/event", "zod"],
    builtins: [],
  },
  /**
   * The trusted wallet service. It has no credentials, so it needs no child process: the native host starts the CLI. It
   * shares no server or tool code with the agent.
   */
  service: {
    name: "service",
    roots: [
      "src/wallet",
      "src/security",
      "src/market/service",
      "src/contracts/service",
      "src/ipc/host",
    ],
    folders: ["src/wallet", "src/security", "src/market", "src/contracts", "src/ipc", "src/config"],
    except: [],
    packages: ["@modelcontextprotocol/client", "@youknow/shared", "viem", "viem/chains", "zod"],
    builtins: [
      "assert",
      "buffer",
      "crypto",
      "events",
      "fs",
      "fs/promises",
      "os",
      "path",
      "process",
      "sqlite",
      "stream",
      "timers",
      "timers/promises",
      "url",
      "util",
    ],
  },
} as const satisfies Record<string, Target>;

const sourceFile = /\.[cm]?[jt]sx?$/;
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const builtins = new Set(builtinModules);
const isBuiltin = (name: string) => name.startsWith("node:") || builtins.has(name);
const withoutPrefix = (name: string) => name.replace(/^node:/, "");
const loaders = new Set(["getBuiltinModule", "createRequire", "dlopen", "_linkedBinding"]);

/** Follows every import of a target through the package and names what it must not reach. An empty list means clean. */
export function findViolations(packageRoot: string, target: Target): string[] {
  const root = realpathSync(packageRoot);
  const options = readOptions(root);
  const violations: string[] = [];
  const seen = new Set<string>();
  const isOwn = (path: string) => isInside(path, target.folders) && !isInside(path, target.except);
  const queue = target.roots
    .flatMap((folder) => listSources(join(root, folder)))
    .filter((file) => isOwn(toPosix(relative(root, file))));

  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const from = toPosix(relative(root, file));
    for (const wanted of readImports(file)) {
      const report = (what: string) => violations.push(`${target.name}: ${from} imports ${what}`);
      if (wanted === undefined) {
        report("a module whose name is computed");
        continue;
      }
      if (isBuiltin(wanted)) {
        if (!target.builtins.includes(withoutPrefix(wanted))) report(wanted);
        continue;
      }
      const found = ts.resolveModuleName(wanted, file, options, ts.sys).resolvedModule
        ?.resolvedFileName;
      const path = found && toPosix(relative(root, realpathSync(found)));
      if (path !== undefined && !path.startsWith("../") && !path.includes("node_modules/")) {
        if (!isOwn(path)) report(path);
        else queue.push(join(root, path));
      } else if (wanted.startsWith(".") || wanted.startsWith("#") || wanted.startsWith("/")) {
        // Outside the package, or not found. Styles and pictures of the page are no code.
        if (
          path !== undefined ||
          sourceFile.test(wanted) ||
          !/\.(?:css|svg|png|woff2)$/.test(wanted)
        )
          report(wanted);
      } else if (!target.packages.includes(wanted)) report(wanted);
    }
  }
  return violations.toSorted();
}

/**
 * The same question for a finished file: which modules has the bundler really put into it? Give it the module ids that the
 * bundler reports. Of a package only the Node modules are judged, by the plugin below.
 */
export function findBundledViolations(
  packageRoot: string,
  target: Target,
  moduleIds: Iterable<string>,
): string[] {
  const root = realpathSync(packageRoot);
  const violations: string[] = [];
  for (const id of moduleIds) {
    // Virtual modules of the bundler begin with a zero byte.
    if (id.startsWith("\0")) continue;
    const path = toPosix(relative(root, id.split("?")[0] ?? id));
    if (path.includes("node_modules/")) continue;
    const isShared =
      path.startsWith("../shared/src/") && target.packages.includes("@youknow/shared");
    const isOwn = isInside(path, target.folders) && !isInside(path, target.except);
    if (!isShared && !isOwn) violations.push(`${target.name}: the bundle contains ${path}`);
  }
  return violations.toSorted();
}

/** For tsdown, Rolldown and Vite: the build of an untrusted program fails when something privileged got into it. */
export const boundaryPlugin = (packageRoot: string, target: Target) => ({
  name: `youknow-boundary-${target.name}`,
  generateBundle(
    _: unknown,
    bundle: Record<
      string,
      { type: string; moduleIds?: string[]; imports?: string[]; dynamicImports?: string[] }
    >,
  ) {
    const chunks = Object.values(bundle).filter(({ type }) => type === "chunk");
    const violations = findBundledViolations(
      packageRoot,
      target,
      chunks.flatMap(({ moduleIds }) => moduleIds ?? []),
    );
    // Also those of the bundled packages, whose sources are not checked.
    for (const name of new Set(
      chunks.flatMap(({ imports, dynamicImports }) => [
        ...(imports ?? []),
        ...(dynamicImports ?? []),
      ]),
    )) {
      if (isBuiltin(name) && !target.builtins.includes(withoutPrefix(name)))
        violations.push(`${target.name}: the bundle imports ${name}`);
    }
    // Without this the check would pass on a bundler that names the field differently.
    if (!chunks.some(({ moduleIds }) => moduleIds?.length))
      violations.push(`${target.name}: the bundle lists no modules`);
    if (violations.length) throw new Error(violations.join("\n"));
  },
});

/** Static and dynamic imports, re-exports, `require` and types. `undefined` stands for a name that is computed. */
function readImports(file: string): (string | undefined)[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const found: (string | undefined)[] = [];
  const text = (node: ts.Node | undefined) =>
    node && ts.isStringLiteralLike(node) ? node.text : undefined;
  const visit = (node: ts.Node): void => {
    // Any mention, because a loader can be renamed, destructured or taken out by a string.
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && loaders.has(node.text))
      found.push(undefined);
    if (ts.isImportDeclaration(node)) found.push(text(node.moduleSpecifier));
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier)
      found.push(text(node.moduleSpecifier));
    else if (ts.isExternalModuleReference(node)) found.push(text(node.expression));
    else if (ts.isImportTypeNode(node))
      found.push(ts.isLiteralTypeNode(node.argument) ? text(node.argument.literal) : undefined);
    else if (ts.isCallExpression(node)) {
      const { expression } = node;
      const isRequire = ts.isIdentifier(expression) && expression.text === "require";
      const isLoader =
        ts.isPropertyAccessExpression(expression) && expression.name.text === "binding";
      if (expression.kind === ts.SyntaxKind.ImportKeyword || isRequire)
        found.push(text(node.arguments[0]));
      else if (isLoader) found.push(undefined);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function listSources(folder: string): string[] {
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter(
      (name) =>
        sourceFile.test(name) && !testFile.test(name) && !name.split(sep).includes("node_modules"),
    )
    .map((name) => join(folder, name));
}

function readOptions(root: string): ts.CompilerOptions {
  const path = join(root, "tsconfig.json");
  const { config } = ts.readConfigFile(path, (name) => readFileSync(name, "utf8"));
  return ts.parseJsonConfigFileContent(config, ts.sys, dirname(resolve(path))).options;
}

const toPosix = (path: string) => path.split(sep).join("/");
const isInside = (path: string, folders: readonly string[]) =>
  folders.some((folder) => path.startsWith(`${folder}/`));
