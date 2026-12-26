import type { Deployment } from "@youknow/shared";
import { beforeEach, expect, it } from "vitest";
import type { Round } from "#/platform/chain/read-rounds";
import type { PriceEvidence } from "../ports/price-evidence";
import { createVoidCheck } from "./create-void-check";

const deployment = { market: `0x${"a".repeat(40)}` } as Deployment;
const round = {
  id: 1n,
  start: 1_000n,
  end: 2_000n,
  benchmark: `0x${"0".repeat(64)}`,
  assets: [`0x${"e".repeat(64)}`],
} as unknown as Round;
const found: PriceEvidence = { kind: "found", data: ["0x01"] };

let time: number;
let evidence: { start: PriceEvidence; end: PriceEvidence };
let stored: Set<string>;
let saved: string[];
let error: string | undefined;
let problems: Set<string>;

beforeEach(() => {
  time = 0;
  evidence = { start: found, end: found };
  stored = new Set();
  saved = [];
  error = undefined;
  problems = new Set();
});

const create = () =>
  createVoidCheck({
    loadPrices: (_, _id, boundary) => (stored.has(boundary) ? ["0x01"] : undefined),
    findEvidence: async (_, second) => (second === 1_000 ? evidence.start : evidence.end),
    settlementFee: async () => 1n,
    trial: { rejection: async () => error },
    savePrices: (_, _id, boundary) => void saved.push(boundary),
    reportProblem: (code, _, isOpen) => {
      if (isOpen) problems.add(code);
      else problems.delete(code);
    },
    now: () => time,
  });
const isHopeless = () => create().isHopeless(deployment, round, { number: 1n, time: 30_000n });

it("is sure when a price does not exist or came too late", async () => {
  evidence.end = { kind: "none" };
  expect(await isHopeless()).toBe(true);
  evidence.end = { kind: "late" };
  expect(await isHopeless()).toBe(true);
});

it("does not believe that a price is missing when it was stored before", async () => {
  evidence.start = { kind: "none" };
  stored.add("start");
  expect(await isHopeless()).toBe(false);
});

it("reports doubts and does not void because of an outage", async () => {
  evidence.start = { kind: "unclear" };
  expect(await isHopeless()).toBe(false);
  expect([...problems]).toEqual(["price_unclear"]);

  evidence.start = { kind: "unknown" };
  expect(await isHopeless()).toBe(false);
  expect(problems.size).toBe(0);
});

it.each(["BadOraclePrice", "ExpoMismatch", "PriceFeedNotFoundWithinRange"])(
  "is sure when the contract refuses the right prices with %s",
  async (name) => {
    error = name;
    expect(await isHopeless()).toBe(true);
  },
);

it.each(["BadOracleData", "InsufficientFee", "WrongFee", "RoundNotOpen", "0x12345678"])(
  "leaves %s to a person",
  async (name) => {
    error = name;
    expect(await isHopeless()).toBe(false);
    expect(saved).toEqual([]);
  },
);

it("stores new prices that the contract accepts, so that the round is settled", async () => {
  expect(await isHopeless()).toBe(false);
  expect(saved).toEqual(["start", "end"]);
});

it("asks about one round once a minute", async () => {
  const check = create();
  expect(check.isDue(deployment, round)).toBe(true);
  await check.isHopeless(deployment, round, { number: 1n, time: 30_000n });
  time = 59_999;
  expect(check.isDue(deployment, round)).toBe(false);
  time = 60_000;
  expect(check.isDue(deployment, round)).toBe(true);
});
