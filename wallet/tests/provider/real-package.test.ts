import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openSession } from "#/wallet/providers/coinbase/session";
import release from "../../desktop/crates/coinbase/release.json";
import { hostOperations, parseHostRequest, parseHostResponse } from "#/ipc/host";
import { readTools, signTools } from "#/wallet/providers/coinbase/tools";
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
  const connection = await processHost(join(folder, "dist/index.js")).openCdp({
    kind: "read_account",
    profile: profileKey,
  });
  if (!connection.ok) throw new Error("not started");
  const exchange: typeof connection.value.exchange = async (message) => {
    const answer = await connection.value.exchange(message);
    if (!answer.ok) return answer;
    // The channel has its own rules for both messages. The real list of tools has to fit them.
    const head = { v: 1, id: "a".repeat(32), binding: "b".repeat(64), op: "cdp_exchange" };
    const payload = { cdpId: "c".repeat(32), message };
    expect(parseHostRequest(hostOperations, { ...head, payload })).toBeDefined();
    const result = { message: answer.value ?? null };
    const response = { ...head, ok: true, result };
    expect(parseHostResponse(hostOperations, "cdp_exchange", response)).toBeDefined();
    return answer;
  };
  const session = await openSession({ exchange }, { ...readTools, ...signTools }, signal);
  connection.value.close();
  expect(session.ok).toBe(true);
});
