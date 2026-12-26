import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { beforeEach, expect, it } from "vitest";
import { createSqliteRoundRequests } from "../adapters/sqlite-round-requests";
import type { RequestResult } from "../ports/round-requests";
import { parseTemplate, requestRound } from "./request-round";

const deployment: Deployment = {
  chainId: 84532,
  market: `0x${"a".repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: `0x${"b".repeat(40)}`,
  priceSource: `0x${"c".repeat(40)}`,
};
let time: number;
let requests: ReturnType<typeof createSqliteRoundRequests>;
beforeEach(() => {
  time = 1_000_500;
  requests = createSqliteRoundRequests(openDatabase());
});

/** `answer`: what the worker does a few seconds after the request. */
const ask = (answer?: RequestResult, delayS = 120) =>
  requestRound({
    requests,
    deployment,
    template: "demo",
    delayS,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
      const [first] = requests.queued();
      if (answer && first && time > 1_005_000) requests.finish(first.id, answer);
    },
    onQueued: () => {},
  });

it("fixes the start at once and returns what the worker answers", async () => {
  const asked = ask({ state: "done", roundId: 7n });
  expect(requests.queued()).toMatchObject([
    { market: deployment.market, template: "demo", start: 1_121n },
  ]);
  expect(await asked).toEqual({ state: "done", roundId: 7n });
  expect(requests.queued()).toEqual([]);

  const reason = "the start has passed";
  time = 1_000_500;
  expect(await ask({ state: "failed", reason })).toEqual({ state: "failed", reason });
});

it("stops waiting when no worker answers", async () => {
  expect(await ask()).toBeUndefined();
  expect(time).toBeGreaterThan(1_121_000);
});

it("refuses a start that is too close and an unknown template", async () => {
  await expect(ask(undefined, 29)).rejects.toThrow("at least 30");
  await expect(ask(undefined, Number.NaN)).rejects.toThrow("at least 30");
  expect(requests.queued()).toEqual([]);
  expect(() => parseTemplate("toString")).toThrow("one of: hour, demo");
});
