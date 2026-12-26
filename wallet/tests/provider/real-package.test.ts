import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openSession } from "#/wallet/providers/coinbase/session";
import release from "../../desktop/crates/coinbase/release.json";
import { profileKey } from "../support/fakes";
import { processHost, signal } from "./stub";

const folder = join(import.meta.dirname, "../../node_modules", release.name);

it("the package in the lockfile is the build that the host accepts", () => {
  for (const [name, expected] of Object.entries(release.files)) {
    const hash = createHash("sha256").update(readFileSync(join(folder, name)));
    expect(hash.digest("hex"), name).toBe(expected);
  }
});

/** With a made-up key and without a question to Coinbase: the CLI answers these messages itself. */
it("the real CLI has the known version and tools", async () => {
  const connection = await processHost(join(folder, "dist/index.js")).openForReading(profileKey);
  if (!connection.ok) throw new Error("not started");
  const session = await openSession(connection.value, signal);
  await connection.value.close();
  expect(session.ok).toBe(true);
});
