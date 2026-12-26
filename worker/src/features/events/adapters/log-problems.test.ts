import { expect, it } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import { createProblemLog } from "./log-problems";

it("writes one line when a problem appears and one when it is gone", () => {
  const lines: string[] = [];
  const report = createProblemLog(
    createLogger({ stream: { write: (line: string) => void lines.push(line) } }),
  );

  for (const isOpen of [false, true, true, false, false]) report("rpc_behind", "0xaa", isOpen);

  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain("rpc_behind");
  expect(lines[1]).toContain("problem is gone");
});
