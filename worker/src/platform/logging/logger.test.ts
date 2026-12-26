import { expect, it } from "vitest";
import { createLogger } from "./logger";

it("writes one JSON object per line and cuts secrets out of messages, context and errors", () => {
  const lines: string[] = [];
  const logger = createLogger({
    secrets: ["abc123"],
    stream: { write: (line) => void lines.push(line) },
  });

  logger.info({ loop: "prices" }, "started");
  logger.error({ err: new Error("bad key 0xABC123"), url: "https://node/abc123" }, "abc123");

  expect(JSON.parse(lines[0] ?? "")).toMatchObject({
    level: "info",
    message: "started",
    loop: "prices",
    timestamp: expect.any(String),
  });
  expect(JSON.parse(lines[1] ?? "")).toMatchObject({
    message: "[redacted]",
    err: { message: "bad key 0x[redacted]" },
  });
  expect(lines[1]).not.toContain("abc123");
});
