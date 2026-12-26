import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { ok, refuse } from "#/contracts/public";
import { openProfileStore, type SavedProfile } from "#/wallet/storage/profiles";
import { fakeClock } from "../support/fakes";
import { address, unwrap } from "./setup";

const saved: SavedProfile = {
  installationId: "install-1",
  profileId: "buyer",
  generation: 3,
  state: "disabled",
  address,
  heldSince: 1_800_000_000n,
};

function newPath() {
  const folder = mkdtempSync(join(tmpdir(), "youknow-store-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  return join(folder, "profiles");
}
const open = (path: string) => openProfileStore({ path, clock: fakeClock(1n) });

it("keeps every profile on its own through a restart", () => {
  const path = newPath();
  const first = unwrap(open(path));
  const other: SavedProfile = {
    ...saved,
    profileId: "other",
    state: "unconfigured",
    address: undefined,
    heldSince: undefined,
  };
  unwrap(first.save(saved));
  unwrap(first.save(other));
  first.close();
  const second = unwrap(open(path));
  expect(second.load(saved)).toEqual(ok(saved));
  expect(second.load(other)).toEqual(ok(other));
  expect(second.load({ ...saved, installationId: "install-2" })).toEqual(ok(undefined));
  second.close();
});

it.skipIf(process.platform === "win32")("can be read by the user alone", () => {
  const path = newPath();
  unwrap(open(path)).close();
  expect(statSync(path).mode & 0o777).toBe(0o600);
});

it("does not open a file of another program", () => {
  const path = newPath();
  writeFileSync(path, "x".repeat(5000));
  expect(open(path)).toEqual(refuse("storage_unavailable"));
});

it("belongs to one service until it is closed", () => {
  const path = newPath();
  const first = unwrap(open(path));
  const second = () => openProfileStore({ path, clock: fakeClock(1n), lockTimeoutMs: 10 });
  expect(second()).toEqual(refuse("storage_unavailable"));
  unwrap(first.save(saved));
  expect(second()).toEqual(refuse("storage_unavailable"));
  first.close();
  unwrap(second()).close();
});

it("answers with a refusal after it was closed", () => {
  const store = unwrap(open(newPath()));
  store.close();
  expect(store.save(saved)).toEqual(refuse("storage_unavailable"));
  expect(store.load(saved)).toEqual(refuse("storage_unavailable"));
});
