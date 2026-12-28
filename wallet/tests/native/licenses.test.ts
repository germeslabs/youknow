import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import policy from "../../desktop/packaging/licenses.json" with { type: "json" };
import {
  checkLibraries,
  findRustNotice,
  readAddedLibraries,
  readRustLibraries,
  rustTargets,
  type System,
} from "../../desktop/packaging/licenses";

/** Needs Rust, but not the built app. Any system can check the crates of all of them. */
const systems = Object.keys(rustTargets) as System[];
const results = systems.map((system) => {
  const crates = readRustLibraries(system);
  return { system, crates, ...checkLibraries([...crates, ...readAddedLibraries(system, crates)]) };
});

it.each(results)("every crate for $system has a license that allows to pass it on", (result) => {
  expect(result.problems).toEqual([]);
  const names = result.crates.map(({ name }) => name);
  expect(names).toContain("tauri");
  // Our own crates are no foreign software.
  expect(names.filter((name) => name.startsWith("youknow"))).toEqual([]);
});

it("each system has its own libraries", () => {
  const systemsWith = (name: string) =>
    results
      .filter(({ checked }) => checked.some(({ library }) => library.name === name))
      .map(({ system }) => system);
  expect(systemsWith("webkit2gtk")).toEqual(["linux-x64"]);
  expect(systemsWith("objc2")).toEqual(["darwin-arm64", "darwin-x64"]);
  expect(systemsWith("Microsoft WebView2 loader")).toEqual(["win32-x64"]);
});

it("the list of undecided libraries has no old entry", () => {
  const found = results.flatMap(({ undecided }) => undecided);
  for (const { name, license } of policy.undecided)
    expect(found.filter((one) => one.startsWith(name) && one.endsWith(`: ${license}`))).not.toEqual(
      [],
    );
});

it("this Rust brings the licenses of its standard library", () => {
  expect(existsSync(findRustNotice())).toBe(true);
});
