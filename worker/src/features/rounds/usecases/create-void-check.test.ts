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
/** What the contract says about the stored prices, when it differs. */
let storedError: string | undefined;
let problems: Set<string>;

beforeEach(() => {
  time = 0;
  evidence = { start: found, end: found };
  stored = new Set();
  saved = [];
  error = undefined;
  storedError = undefined;
  problems = new Set();
});

const create = () =>
  createVoidCheck({
    loadPrices: (_, _id, boundary) => (stored.has(boundary) ? ["0x02"] : undefined),
    findEvidence: async (_, second) => (second === 1_000 ? evidence.start : evidence.end),
    settlementFee: async () => 1n,
    trial: { rejection: async (_, _id, { end }) => (end[0] === "0x02" ? storedError : error) },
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

it("tries the stored prices when the server says now that one of them came too late", async () => {
  evidence.end = { kind: "late" };
  stored = new Set(["start", "end"]);
  expect(await isHopeless()).toBe(false);
  storedError = "WrongFee";
  expect(await isHopeless()).toBe(false);
  storedError = "BadOraclePrice";
  expect(await isHopeless()).toBe(true);

  // Without the other boundary the contract cannot be asked.
  stored = new Set(["end"]);
  expect(await isHopeless()).toBe(false);
});

it("does not void when the contract refuses the new prices but takes the stored ones", async () => {
  stored = new Set(["start", "end"]);
  error = "BadOraclePrice";
  expect(await isHopeless()).toBe(false);
  storedError = "BadOraclePrice";
  expect(await isHopeless()).toBe(true);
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
  expect(check.nextAt(deployment, round)).toBe(0);
  time = 5_000;
  await check.isHopeless(deployment, round, { number: 1n, time: 30_000n });
  expect(check.nextAt(deployment, round)).toBe(65_000);
});
