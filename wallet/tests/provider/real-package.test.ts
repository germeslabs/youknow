import { createHash, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { openSession } from "#/wallet/providers/coinbase/session";
import release from "../../desktop/crates/coinbase/release.json";
import { hostOperations, parseHostRequest, parseHostResponse } from "#/ipc/host";
import { readTools, signTools } from "#/wallet/providers/coinbase/tools";
import { profileKey } from "../support/fakes";
import { processHost, signal, stubHost } from "./stub";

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

/** Why each call has its own process. The stand-in must do the same, or the other tests would not notice a second call. */
it.each(["the real CLI", "the stand-in"])("%s has no key for a second call", async (which) => {
  let questions = 0;
  const server = createServer((_, response) => {
    questions += 1;
    response.setHeader("content-type", "application/json").end('{"accounts":[]}');
  });
  // Coinbase is not asked: the address below is this server.
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => void server.close());
  const { port } = server.address() as AddressInfo;
  const host =
    which === "the stand-in"
      ? stubHost()
      : processHost(join(folder, "dist/index.js"), {
          CDP_URL: `http://127.0.0.1:${port}`,
          CDP_KEY_ID: "00000000-0000-4000-8000-000000000000",
          CDP_KEY_SECRET: newKeySecret(),
        });
  const connection = await host.openCdp({ kind: "read_account", profile: profileKey });
  if (!connection.ok) throw new Error("not started");
  onTestFinished(() => connection.value.close());
  const session = await openSession(connection.value, readTools, signal);
  if (!session.ok) throw new Error("no session");
  expect(await session.value.call("cdp_evm_accounts_list", {})).toMatchObject({ ok: true });
  expect(await session.value.call("cdp_evm_accounts_list", {})).toMatchObject({ ok: false });
  expect(questions).toBe(which === "the stand-in" ? 0 : 1);
});

/** In the format of Coinbase: the seed and the public key of Ed25519. */
function newKeySecret() {
  const { d = "", x = "" } = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  return Buffer.concat([d, x].map((part) => Buffer.from(part, "base64url"))).toString("base64");
}
