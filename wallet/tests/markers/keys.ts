import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import cdpTools from "../provider/cdp-tools-2.0.182.json" with { type: "json" };

/**
 * New keys for every run, of the shapes that the import accepts. Nobody has registered them anywhere, so they open nothing.
 */
export function makeKeys() {
  const pair = generateKeyPairSync("ed25519");
  const seed = pair.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32);
  const publicKey = pair.publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const wallet = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return {
    keyId: randomUUID(),
    keySecret: Buffer.concat([seed, publicKey]).toString("base64"),
    walletSecret: wallet.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
  };
}
export type Keys = ReturnType<typeof makeKeys>;

export type CoinbaseAnswers = {
  accounts: unknown[][];
  faults?: Record<string, { kind: "error"; text: string }>;
};

/** The only folder from which the build with markers takes anything, see `desktop/src-tauri/src/markers.rs`. */
export function createFolder(folder: string) {
  const cli = join(folder, "cdp-cli");
  mkdirSync(join(cli, "dist"), { recursive: true });
  // Slow enough that the test sees the process and its environment.
  const script = `${readFileSync(join(import.meta.dirname, "../provider/stub-cdp.mjs"), "utf8")}
import { setTimeout as pause } from "node:timers/promises";
`.replace("createInterface({ input", "await pause(700);\ncreateInterface({ input");
  const files = { "package.json": '{"type":"module"}', "dist/index.js": script };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(cli, name), content);
  const hashes = Object.entries(files).map(([name, content]) => [
    name,
    createHash("sha256").update(content).digest("hex"),
  ]);
  // Without the answers, which change during the test.
  const release = { version: "2.0.182", files: Object.fromEntries(hashes) as object };
  writeFileSync(join(cli, "release.json"), JSON.stringify(release));

  return {
    /** What the owner chooses in the file windows. Each file gets a name that is found if somebody passes it on. */
    choose(keyFile: string, walletSecretFile?: string): string[] {
      const chosen = { "choose-key-file": keyFile, "choose-wallet-secret-file": walletSecretFile };
      return Object.entries(chosen).flatMap(([window, content]) => {
        if (content === undefined) {
          writeFileSync(join(folder, window), "");
          return [];
        }
        const name = `owner-file-${randomBytes(8).toString("hex")}`;
        writeFileSync(join(folder, name), content);
        writeFileSync(join(folder, window), join(folder, name));
        return [name];
      });
    },
    answer: ({ accounts, faults = {} }: CoinbaseAnswers) =>
      writeFileSync(
        join(cli, "dist/scenario.json"),
        JSON.stringify({
          tools: cdpTools,
          accounts,
          faults,
          balances: [[]],
          projectPolicies: [[]],
          accountPolicies: {},
        }),
      ),
  };
}
