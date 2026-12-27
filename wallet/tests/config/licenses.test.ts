import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import policy from "../../desktop/packaging/licenses.json" with { type: "json" };
import {
  checkLibraries,
  chooseLicenses,
  describeLibraries,
  type Library,
  readBundledLibraries,
  readNpmLibraries,
} from "../../desktop/packaging/licenses";

// The crates are checked in `tests/native/licenses.test.ts`, because that needs Rust.
const library = (license: string | undefined, texts = ["Some text"]): Library => ({
  name: "made-up",
  version: "1.0.0",
  license,
  source: "https://example.com",
  texts,
});

it("every npm package in the programs has a license that allows to pass it on", () => {
  const libraries = readBundledLibraries();
  const names = libraries.map(({ name }) => name);
  // One of the agent, of the service and of the window, the Coinbase CLI, and one that another package has copied.
  for (const name of ["@modelcontextprotocol/server", "viem", "react-dom", "@coinbase/cdp-cli"])
    expect(names).toContain(name);
  expect(names).toContain("ajv");
  const { problems, undecided } = checkLibraries(libraries);
  expect(problems).toEqual([]);
  expect(undecided).toEqual([]);
  expect(policy.copied.map(({ name }) => name).filter((name) => !names.includes(name))).toEqual([]);
});

describe("an SPDX expression", () => {
  const allowed = ["MIT", "Apache-2.0", "Unicode-3.0", "Apache-2.0 WITH LLVM-exception"];
  it.each([
    ["MIT", ["MIT"]],
    ["Apache-2.0 OR MIT", ["MIT"]],
    ["MIT/Apache-2.0", ["MIT"]],
    ["GPL-3.0-only OR Apache-2.0", ["Apache-2.0"]],
    ["(MIT OR Apache-2.0) AND Unicode-3.0", ["MIT", "Unicode-3.0"]],
    ["GPL-2.0-only OR MIT AND Unicode-3.0", ["MIT", "Unicode-3.0"]],
    ["Apache-2.0 WITH LLVM-exception", ["Apache-2.0 WITH LLVM-exception"]],
    ["GPL-3.0-only", undefined],
    ["MIT AND GPL-3.0-only", undefined],
    ["(MIT OR Apache-2.0) AND GPL-3.0-only", undefined],
    ["Apache-2.0 WITH Other-exception", undefined],
    ["UNLICENSED", undefined],
  ])("%s", (expression, chosen) => {
    expect(chooseLicenses(expression, allowed)).toEqual(chosen);
  });
  it.each(["", "MIT OR", "(MIT", "MIT)", "SEE LICENSE IN file"])(
    "%j cannot be read",
    (expression) => {
      expect(() => chooseLicenses(expression, allowed)).toThrow(/Cannot read/);
    },
  );
});

describe("the check stops the build", () => {
  it.each([
    ["no license", library(undefined), "made-up 1.0.0 names no license"],
    [
      "a license that is not allowed",
      library("AGPL-3.0-only"),
      "made-up 1.0.0 is under AGPL-3.0-only, which is not allowed",
    ],
    [
      "an allowed license without its text",
      library("ISC", []),
      "made-up 1.0.0 has no text of its license ISC",
    ],
  ])("at %s", (_, one, problem) => {
    expect(checkLibraries([one]).problems).toEqual([problem]);
  });

  it("when an undecided library changes its license", () => {
    const rules = { allowed: ["MIT"], undecided: [{ name: "made-up", license: "MPL-2.0" }] };
    expect(checkLibraries([library("MPL-2.0")], rules)).toMatchObject({
      problems: [],
      undecided: ["made-up 1.0.0: MPL-2.0"],
    });
    expect(checkLibraries([library("GPL-3.0-only")], rules).problems).toHaveLength(1);
  });
});

describe("packages on the disk", () => {
  let root = "";
  const write = (file: string, content: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "licenses-"));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("a new package without a license, and one that it has copied, are both found", () => {
    write("node_modules/@some/one/package.json", '{ "name": "@some/one", "version": "2.0.0" }');
    write(
      "node_modules/@some/one/dist/index.js",
      "//#region ../node_modules/.pnpm/@other+two@3.1.0_zod@4.0.0/node_modules/@other/two/index.js\n",
    );
    const libraries = readNpmLibraries(
      ["src/own.ts", "node_modules/@some/one/dist/index.js"],
      root,
    );
    expect(checkLibraries(libraries).problems).toEqual([
      "@some/one 2.0.0 names no license",
      "@other/two 3.1.0 names no license",
    ]);
  });

  it("the texts come from the package, also those of the code that it has copied", () => {
    write(
      "node_modules/three/package.json",
      '{ "name": "three", "version": "1.0.0", "license": "MIT" }',
    );
    write("node_modules/three/LICENSE.md", "The main text\r\n");
    write("node_modules/three/src/vendor/NOTICE", "The text of the copied code");
    write("node_modules/three/src/license.js", "no text");
    write("node_modules/three/index.js", "");
    const [three] = readNpmLibraries(["node_modules/three/index.js"], root);
    expect(three?.texts).toEqual(["The main text", "The text of the copied code"]);
  });
});

it("the file names every library, its source and the chosen license, and has each text once", () => {
  const { checked } = checkLibraries([
    { ...library("Apache-2.0 OR MIT"), name: "one" },
    { ...library("ISC"), name: "two" },
    { ...library("MIT", []), name: "three", authors: ["Somebody"] },
  ]);
  const text = describeLibraries(checked);
  expect(text).toContain("one 1.0.0: Apache-2.0 OR MIT -> MIT\n    https://example.com");
  expect(text.split("Some text")).toHaveLength(2);
  expect(text).toMatch(/three 1\.0\.0 \(by Somebody\)\n=+\n\nMIT License/);
});
