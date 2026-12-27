import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** `tests/whole` shows what the value does. The program itself cannot be started in a test without the real market. */
it("the wallet service buys nothing until W02 has a result", () => {
  const program = readFileSync(
    new URL("../../src/wallet/service/main.ts", import.meta.url),
    "utf8",
  );
  expect(program.match(/hasTestSignature.*/g)).toEqual(["hasTestSignature: false,"]);
});
