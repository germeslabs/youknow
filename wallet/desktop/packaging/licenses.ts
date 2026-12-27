import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import policy from "./licenses.json" with { type: "json" };

/**
 * The licenses of everything that an installer carries, read from the libraries of this very build. `licenses.json` says
 * which licenses are allowed. Changing `allowed` or `undecided` is a decision of the owners of the repository.
 */
export type Library = {
  name: string;
  version: string;
  /** An SPDX expression, or nothing when the library names no license. */
  license: string | undefined;
  source: string;
  texts: string[];
  /** For a library whose package has no license text. */
  authors?: string[];
};
export type System = keyof typeof rustTargets;
type Undecided = { name: string; license: string };
type Rules = { allowed: readonly string[]; undecided: readonly Undecided[] };

export const rustTargets = {
  "linux-x64": "x86_64-unknown-linux-gnu",
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "win32-x64": "x86_64-pc-windows-msvc",
};
/** What `package.ts` builds into an installer. */
const programs = ["youknow-wallet-desktop", "youknow-wallet-agent"];
const bundles = ["agent", "service", "webview"];

const wallet = fileURLToPath(new URL("../../", import.meta.url));
const desktop = join(wallet, "desktop");
const readText = (file: string) => readFileSync(file, "utf8").replaceAll("\r\n", "\n").trim();
const ownText = (file: string) => readText(join(desktop, "packaging/licenses", file));

/**
 * The licenses that we have to follow under an SPDX expression, or nothing when it leaves no allowed way. Of a choice it
 * takes the one that comes first in `allowed`. Cargo also knows the old `MIT/Apache-2.0`.
 */
export function chooseLicenses(
  expression: string,
  allowed: readonly string[],
): string[] | undefined {
  const words = expression.replaceAll("/", " OR ").match(/[()]|[^\s()]+/g) ?? [];
  const isWord = (word: string) => words[0] === word;
  const rank = (ids: string[]) => Math.max(...ids.map((id) => allowed.indexOf(id)));

  function readOne(): string[] | undefined {
    const word = words.shift();
    if (word === "(") {
      const inner = readOr();
      if (words.shift() !== ")") throw new Error(`Cannot read the license ${expression}`);
      return inner;
    }
    if (word === undefined || /^(?:AND|OR|WITH|\))$/.test(word))
      throw new Error(`Cannot read the license ${expression}`);
    const id = isWord("WITH") ? [word, words.shift(), words.shift()].join(" ") : word;
    return allowed.includes(id) ? [id] : undefined;
  }
  function readAnd(): string[] | undefined {
    let all = readOne();
    while (isWord("AND")) {
      words.shift();
      const next = readOne();
      all = all && next && [...new Set([...all, ...next])];
    }
    return all;
  }
  function readOr(): string[] | undefined {
    let best = readAnd();
    while (isWord("OR")) {
      words.shift();
      const next = readAnd();
      if (next && (!best || rank(next) < rank(best))) best = next;
    }
    return best;
  }
  const chosen = readOr();
  if (words.length) throw new Error(`Cannot read the license ${expression}`);
  return chosen;
}

const licenseFile = /^(?:un)?(?:licen[cs]e|copying|copyright|notice)s?(?:[-_.].*)?$/i;
const codeFile = /\.(?:rs|[cm]?[jt]sx?|html|json|spdx)$/i;
/** Also in the folders below: a library names there whose code it has copied. */
const readTexts = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes("node_modules", folder.length))
    .filter(
      ({ name, parentPath }) =>
        (licenseFile.test(name) || /^licenses$/i.test(basename(parentPath))) &&
        !codeFile.test(name),
    )
    .map(({ name, parentPath }) => join(parentPath, name))
    .toSorted()
    .map(readText)
    .filter(Boolean);

type NpmManifest = { name?: string; version?: string; license?: unknown };
/** The npm packages behind a list of files, and the packages that those files say they have copied. */
export function readNpmLibraries(files: Iterable<string>, root = wallet): Library[] {
  const libraries = new Map<string, Library>();
  for (const file of files) {
    const [, folder] = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file) ?? [];
    if (folder === undefined) continue;
    const manifest = JSON.parse(
      readFileSync(join(root, folder, "package.json"), "utf8"),
    ) as NpmManifest;
    const { name = folder, version = "", license } = manifest;
    const source = `https://www.npmjs.com/package/${name}/v/${version}`;
    if (!libraries.has(`${name}@${version}`))
      libraries.set(`${name}@${version}`, {
        name,
        version,
        license: typeof license === "string" ? license : undefined,
        source,
        texts: readTexts(join(root, folder)),
      });

    // Bundlers of our kind leave such a line above each file that they have put into a package.
    const code = readFileSync(join(root, file), "utf8");
    for (const [, path = ""] of code.matchAll(/^\/\/#region (.*node_modules\/.*)$/gm)) {
      const [, copied = ""] = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path) ?? [];
      if (copied === name) continue;
      const [, copiedVersion = ""] =
        /node_modules\/\.pnpm\/(?:@[^/+]+\+)?[^/@]+@([^/_(]+)/.exec(path) ?? [];
      const known = policy.copied.find((one) => one.name === copied);
      libraries.set(`${copied}@${copiedVersion}`, {
        name: copied,
        version: copiedVersion,
        license: known?.license,
        source: `https://www.npmjs.com/package/${copied}/v/${copiedVersion}`,
        texts: known ? [ownText(known.text)] : [],
      });
    }
  }
  return [...libraries.values()];
}

type Crate = {
  name: string;
  version: string;
  license: string | null;
  authors: string[];
  manifest_path: string;
};
/** The crates that are compiled into the programs for one system, without those that only run during the build. */
export function readRustLibraries(system: System): Library[] {
  const target = rustTargets[system];
  const cargo = (...args: string[]) =>
    execFileSync("cargo", [...args, "--locked"], {
      cwd: desktop,
      encoding: "utf8",
      maxBuffer: 2 ** 28,
      stdio: ["ignore", "pipe", "inherit"],
    });
  const { packages } = JSON.parse(
    cargo("metadata", "--format-version=1", `--filter-platform=${target}`),
  ) as { packages: Crate[] };
  const crates = new Map(packages.map((one) => [`${one.name} v${one.version}`, one]));
  const wanted = programs.flatMap((program) => ["-p", program]);
  const tree = cargo(
    "tree",
    ...wanted,
    `--target=${target}`,
    "--edges=normal,no-proc-macro",
    "--prefix=none",
    "--format={p}",
  );
  const names = tree.matchAll(/^(\S+ v\S+)(.*)$/gm);
  // A folder in brackets is a crate of this repository.
  const foreign = [...names].filter(([, , rest = ""]) => !/\((?!\*\)|proc-macro\))/.test(rest));
  return [...new Set(foreign.map(([, name = ""]) => name))].map((id) => {
    const crate = crates.get(id);
    if (!crate) throw new Error(`Cargo does not describe ${id}`);
    const { name, version, license, authors } = crate;
    return {
      name,
      version,
      license: license ?? undefined,
      source: `https://crates.io/crates/${name}/${version}`,
      texts: readTexts(dirname(crate.manifest_path)),
      authors: authors.map((author) => author.replace(/\s*<.*>/, "")),
    };
  });
}

/** What neither npm nor Cargo knows about, from `licenses.json`. */
export function readAddedLibraries(system: System, others: readonly Library[]): Library[] {
  return policy.added
    .filter((one) => !("system" in one) || one.system === system)
    .filter((one) => !("with" in one) || others.some(({ name }) => name === one.with))
    .map(({ name, license, source, ...rest }) => ({
      name,
      version: "",
      license,
      source,
      texts: "text" in rest && rest.text ? [ownText(rest.text)] : [],
    }));
}

/** The npm packages in the finished programs. `pnpm build` writes the lists. */
export const readBundledLibraries = (): Library[] =>
  readNpmLibraries([
    ...bundles.flatMap(
      (name) =>
        JSON.parse(readFileSync(join(wallet, `dist/modules/${name}.json`), "utf8")) as string[],
    ),
    "node_modules/@coinbase/cdp-cli/dist/index.js",
  ]);

const label = ({ name, version }: Library) => (version ? `${name} ${version}` : name);

/** `problems` stop the build. `undecided` has the libraries that an owner of the repository has to decide about. */
export function checkLibraries(libraries: readonly Library[], rules: Rules = policy) {
  const problems: string[] = [];
  const undecided: string[] = [];
  const checked = libraries.map((library) => {
    const { name, license } = library;
    if (!license) {
      problems.push(`${label(library)} names no license`);
      return { library, chosen: [] };
    }
    if (rules.undecided.some((one) => one.name === name && one.license === license)) {
      undecided.push(`${label(library)}: ${license}`);
      return { library, chosen: [license] };
    }
    const chosen = chooseLicenses(license, rules.allowed);
    if (!chosen) problems.push(`${label(library)} is under ${license}, which is not allowed`);
    else if (!library.texts.length && !chosen.every((id) => id in policy.standardTexts))
      problems.push(`${label(library)} has no text of its license ${license}`);
    return { library, chosen: chosen ?? [] };
  });
  return { checked, problems, undecided };
}

const line = "=".repeat(80);
/** One file for the owner: first who is in the program, then every different text once. */
export function describeLibraries(checked: ReturnType<typeof checkLibraries>["checked"]): string {
  const sorted = checked.toSorted((a, b) =>
    label(a.library).localeCompare(label(b.library), "en", { numeric: true }),
  );
  const standard: Record<string, string> = policy.standardTexts;
  const users = new Map<string, string[]>();
  const add = (text: string, user: string) => users.set(text, [...(users.get(text) ?? []), user]);
  for (const { library, chosen } of sorted) {
    for (const text of library.texts) add(text, label(library));
    if (library.texts.length) continue;
    const authors = library.authors?.length ? ` (by ${library.authors.join(", ")})` : "";
    for (const id of chosen)
      if (standard[id]) add(ownText(standard[id]), `${label(library)}${authors}`);
  }
  return [
    "YouKnow Wallet contains the software below. Each part belongs to its authors and stays under its own license.",
    "Where a library offers several licenses, the one that we use is named after the arrow.",
    "",
    "Two parts have their own files: Node.js in runtime/NODE-LICENSE.txt, the Rust standard library in",
    "RUST-LIBRARY.html beside this file. The license of the wallet itself is in LICENSE.txt.",
    "",
    ...sorted.flatMap(({ library, chosen }) => {
      const used = chosen.join(" AND ");
      const choice = used === library.license ? used : `${library.license} -> ${used}`;
      return [`${label(library)}: ${choice}`, `    ${library.source}`];
    }),
    ...[...users].flatMap(([text, names]) => ["", line, ...names, line, "", text]),
    "",
  ].join("\n");
}

/** The licenses of the standard library, as the installed Rust brings them. */
export function findRustNotice(): string {
  const root = execFileSync("rustc", ["--print", "sysroot"], { cwd: desktop, encoding: "utf8" });
  const file = join(root.trim(), "share/doc/rust/COPYRIGHT-library.html");
  if (!existsSync(file)) throw new Error("This Rust has no license file. Install it with rustup");
  return file;
}

export function collectLicenses(system: System) {
  const found = [...readBundledLibraries(), ...readRustLibraries(system)];
  const { checked, problems, undecided } = checkLibraries([
    ...found,
    ...readAddedLibraries(system, found),
  ]);
  if (problems.length) throw new Error(`Licenses:\n${problems.join("\n")}`);
  return { text: describeLibraries(checked), undecided };
}
