import { beforeEach, expect, it } from "vitest";
import type { Hex } from "../domain/price-set";
import type { PriceAnswer } from "../ports/price-server";
import { createEvidenceFinder } from "./create-evidence-finder";

const eth: Hex = `0x${"e".repeat(64)}`;
const sol: Hex = `0x${"5".repeat(64)}`;
const SECOND = 10_000;
const NOW = 50_000;

/** What the server answers about another second than the boundary. */
let control: (second: number) => PriceAnswer;
beforeEach(() => {
  control = (second) => prices(0, second - 1, second);
});

const find = (answer: PriceAnswer, latest?: [string, number][], now = NOW) =>
  createEvidenceFinder({
    pricesAt: async (_, second) => (second === SECOND ? answer : control(second)),
    latestTimes: async () => latest && new Map(latest),
  })([eth, sol], SECOND, now);
const prices = (delay: number, prev = SECOND - 1, second = SECOND): PriceAnswer => ({
  kind: "prices",
  data: ["0x01"],
  prices: [eth, sol].map((feed) => ({
    feed,
    price: 1n,
    publishTime: second + (feed === sol ? delay : 0),
    prevPublishTime: prev,
  })),
});

it("believes a 404 only when the server has a current price of every feed", async () => {
  const missing: PriceAnswer = { kind: "not found" };
  const current: [string, number][] = [
    [eth, NOW],
    [sol, NOW - 60],
  ];
  expect((await find(missing, current)).kind).toBe("none");
  expect((await find(missing, [[eth, NOW]])).kind).toBe("unclear");
  expect((await find(missing, [current[0] ?? ["", 0], [sol, NOW - 61]])).kind).toBe("unclear");
  expect((await find(missing)).kind).toBe("unclear");
});

it("does not believe a 404 while the server has no old prices on both sides of it", async () => {
  const current: [string, number][] = [
    [eth, NOW],
    [sol, NOW],
  ];
  expect((await find({ kind: "not found" }, current)).kind).toBe("none");
  const controls: PriceAnswer[] = [
    { kind: "not found" },
    { kind: "unavailable", reason: "" },
    prices(0),
    { kind: "prices", data: ["0x01"], prices: [] },
  ];
  for (const other of controls) {
    // The archive has stopped before the boundary, or answers about nothing before it.
    for (const isBroken of [(at: number) => at > SECOND, (at: number) => at < SECOND]) {
      control = (at) => (isBroken(at) ? other : prices(0, at - 1, at));
      expect((await find({ kind: "not found" }, current)).kind).toBe("unclear");
    }
  }
});

it("does not take a 404 of the last ten minutes for a missing price", async () => {
  const current = (now: number): [string, number][] => [
    [eth, now],
    [sol, now],
  ];
  const kindAfter = async (delay: number) =>
    (await find({ kind: "not found" }, current(SECOND + delay), SECOND + delay)).kind;
  expect(await kindAfter(60)).toBe("unknown");
  expect(await kindAfter(600)).toBe("unknown");
  expect(await kindAfter(601)).toBe("none");
});

it("tells a late price from a usable one", async () => {
  expect(await find(prices(60))).toEqual({ kind: "found", data: ["0x01"] });
  expect(await find(prices(61))).toEqual({ kind: "late" });
});

it("concludes nothing from an outage, a rejected key or a price of another second", async () => {
  expect((await find({ kind: "unavailable", reason: "" })).kind).toBe("unknown");
  expect((await find({ kind: "key rejected", reason: "" })).kind).toBe("unknown");
  expect((await find(prices(61, SECOND))).kind).toBe("unknown");
});
