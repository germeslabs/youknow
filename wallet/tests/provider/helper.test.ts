import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "tsdown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerQuestion } from "#/wallet/providers/coinbase/helper";
import { buyer, marker, seller } from "../support/fakes";
import vectors from "./helper-vectors.json";
import { balance, signal, stubPackage } from "./stub";

const scenario = {
  accounts: [[{ address: buyer, name: "buyer" }, { address: seller }]],
  balances: [[balance("9007199254740993")]],
};

describe("one question", () => {
  it.each(["list_accounts", "get_account", "usdc_balance", "read_policies"] as const)(
    "%s is answered as the vectors say",
    async (operation) => {
      const answer = await answerQuestion(
        vectors.questions[operation],
        stubPackage(scenario),
        signal,
      );
      expect(answer).toBe(vectors.answers[operation]);
    },
  );

  it("names the public code and the reason of a refusal", async () => {
    const answer = await answerQuestion(vectors.questions.get_account, stubPackage(), signal);
    expect(answer).toBe(vectors.answers.missing);
  });

  it("is not answered when it has a field too many, such as a Wallet Secret", async () => {
    const question = JSON.parse(vectors.questions.list_accounts) as object;
    for (const wrong of [
      { ...question, walletSecret: marker.walletSecret },
      { ...question, version: 2 },
      { ...question, operation: "sign" },
    ]) {
      expect(await answerQuestion(JSON.stringify(wrong), stubPackage(), signal)).toBeUndefined();
    }
    expect(await answerQuestion("not JSON", stubPackage(), signal)).toBeUndefined();
  });
});

/** The built program with the real CLI. The CLI refuses the made-up key itself, before it would ask Coinbase. */
describe("the program", () => {
  const folder = mkdtempSync(join(tmpdir(), "youknow-coinbase-helper-"));
  const cli = join(import.meta.dirname, "../../node_modules/@coinbase/cdp-cli");
  beforeAll(() =>
    build({
      cwd: join(import.meta.dirname, "../.."),
      config: false,
      entry: { "coinbase-helper": "src/wallet/providers/coinbase/helper-main.ts" },
      outDir: folder,
      platform: "node",
      fixedExtension: false,
      dts: false,
      deps: { alwaysBundle: [/.*/], onlyBundle: false },
      logLevel: "silent",
    }),
  );
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  const run = (input: string, isClosed = false) =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const helper = spawn(process.execPath, [join(folder, "coinbase-helper.js"), cli], {
        env: {},
      });
      let output = "";
      const collect = (chunk: Buffer) => {
        output += String(chunk);
      };
      helper.stdout.on("data", collect);
      helper.stderr.on("data", collect);
      helper.once("close", (code) => resolve({ code, output }));
      helper.stdin.on("error", () => {});
      if (isClosed) helper.stdin.end(input);
      else helper.stdin.write(input);
    });

  it("answers once and ends although the pipe stays open", async () => {
    expect(await run(`${vectors.questions.list_accounts}\n`)).toEqual({
      code: 0,
      output: '{"version":1,"ok":false,"code":"provider_unavailable","outcome":"request_failed"}\n',
    });
  });

  it("cancels when the service goes away", async () => {
    expect(await run(`${vectors.questions.list_accounts}\n`, true)).toEqual({
      code: 0,
      output: '{"version":1,"ok":false,"code":"cancelled","outcome":"cancelled"}\n',
    });
  });

  it("says nothing about a question it does not understand", async () => {
    for (const input of ["{}\n", "a\nb\n", "x".repeat(20_000)])
      expect(await run(input)).toEqual({ code: 2, output: "" });
    expect(await run("", true)).toEqual({ code: 2, output: "" });
  });
});
