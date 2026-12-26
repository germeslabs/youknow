import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cdpRelease } from "#/wallet/providers/coinbase";
import { openSession } from "#/wallet/providers/coinbase/session";
import { signal } from "./stub";

/**
 * The real CLI, with a made-up key and without a single question to Coinbase: `initialize` and `tools/list` are answered
 * by the process itself. Skipped until the package is a dev dependency.
 */
const packageFolder = join(import.meta.dirname, "../../node_modules/@coinbase/cdp-cli");

describe.skipIf(!existsSync(packageFolder))("the real @coinbase/cdp-cli", () => {
  it("is the pinned build, starts without rights on this computer and has the known tools", async () => {
    const session = await openSession(
      { nodePath: process.execPath, packageFolder, release: cdpRelease, timeoutMs: 15_000 },
      { keyId: "made-up", keySecret: "made-up" },
      signal,
    );
    expect(session.ok).toBe(true);
    if (session.ok) await session.value.close();
  });
});
