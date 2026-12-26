import { type Deployment, roundTemplates } from "@youknow/shared";
import { beforeEach, expect, it } from "vitest";
import type { Round } from "#/platform/chain/read-rounds";
import type { RequestResult, RoundRequest } from "../ports/round-requests";
import { createOrganizerActions } from "./create-organizer-actions";

const deployment = (digit: string): Deployment => ({
  chainId: 84532,
  market: `0x${digit.repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: `0x${"b".repeat(40)}`,
  priceSource: `0x${"c".repeat(40)}`,
});
const [current, old] = [deployment("a"), deployment("d")];
const TEN = 36_000;
const HOUR = 3_600;
const round = (id: bigint, start: number, status = 1): Round => ({
  id,
  start: BigInt(start),
  end: BigInt(start + 3_300),
  revealWindow: 3_600n,
  voidDelay: 21_600n,
  settledAt: 0n,
  status,
  benchmark: `0x${"0".repeat(64)}`,
  assets: roundTemplates.hour.assets,
});
const openKey = (start: number) => `open:${current.market}:${start}:3300`;
const settleKey = ({ market }: Deployment, id: number) => `settle:${market}:${id}`;

let time: number;
let rounds: Map<Deployment, Round[]>;
let withoutPrices: Set<bigint>;
let withoutFee: Set<string>;
let broken: Set<Deployment>;
let delayed: Set<string>;
let problems: Set<string>;
let errors: string[];
let requests: RoundRequest[];
let watched: Deployment[];
let results: Map<string, RequestResult>;
let mistakes: string[];
let hopeless: Set<bigint>;
let checked: bigint[];
let nextCheck: Map<bigint, number>;
/** Seconds. */
let checkTakes: number;
let reads: bigint[][];

beforeEach(() => {
  time = TEN;
  rounds = new Map();
  withoutPrices = new Set();
  withoutFee = new Set();
  broken = new Set();
  delayed = new Set();
  problems = new Set();
  errors = [];
  requests = [];
  watched = [current, old];
  results = new Map();
  mistakes = [];
  hopeless = new Set();
  checked = [];
  nextCheck = new Map();
  checkTakes = 0;
  reads = [];
});

function actions(
  options: { series?: { lastStart: bigint } } = { series: { lastStart: 10n ** 9n } },
) {
  const choose = createOrganizerActions({
    reader: {
      latestBlock: () => Promise.reject(new Error("the queue gives the block")),
      roundCount: async (item) => {
        if (broken.has(item)) throw new Error("not a market");
        return BigInt(rounds.get(item)?.length ?? 0);
      },
      rounds: async (item, ids) => {
        reads.push(ids);
        return (rounds.get(item) ?? []).filter(({ id }) => ids.includes(id));
      },
      entryCount: async () => 0n,
      entries: async () => [],
    },
    loadPrices: (_, { id }, boundary) =>
      withoutPrices.has(id) ? undefined : [boundary === "start" ? "0x01" : "0x02"],
    settlementFee: async ({ market }) => {
      if (withoutFee.has(market)) throw new Error("reverted");
      return 40n;
    },
    voidCheck: {
      nextAt: (_, { id }) => nextCheck.get(id) ?? 0,
      isHopeless: async (_, { id }) => {
        checked.push(id);
        nextCheck.set(id, (time + 60) * 1_000);
        time += checkTakes;
        return hopeless.has(id);
      },
      forget: () => {},
    },
    requests: {
      queued: () => requests.filter(({ id }) => !results.has(id)),
      finish: (id, result) => void results.set(id, result),
    },
    findMistakes: async () => mistakes,
    deployments: [current, old],
    watched,
    current,
    ...options,
    reportProblem: (code, subject, isOpen) => {
      if (isOpen) problems.add(`${code} ${subject}`);
      else problems.delete(`${code} ${subject}`);
    },
    onError: (_, subject) => errors.push(subject),
    now: () => time * 1_000,
  });
  return async () =>
    choose({
      block: { number: 1n, timestampMs: time * 1_000 },
      isDelayed: (key) => delayed.has(key),
    });
}

it("opens the next hour once, and not when the round exists on an older market", async () => {
  const choose = actions();
  expect((await choose())?.key).toBe(openKey(TEN + HOUR));

  rounds.set(old, [round(1n, TEN + HOUR)]);
  expect(await choose()).toBeUndefined();
});

it("opens nothing when the series is off or another market cannot be read", async () => {
  expect(await actions({})()).toBeUndefined();

  broken.add(old);
  const choose = actions();
  expect(await choose()).toBeUndefined();
  expect(errors).toEqual([old.market]);
  expect([...problems]).toEqual([]);
  time += 180;
  await choose();
  expect([...problems]).toEqual([`market_unreadable ${old.market}`]);

  broken.clear();
  expect((await choose())?.key).toBe(openKey(TEN + HOUR));
  expect([...problems]).toEqual([]);
});

it("settles a round again when a reorganization has undone the settlement", async () => {
  const choose = actions({});
  time = TEN + HOUR;
  rounds.set(current, [round(1n, TEN, 2)]);
  expect(await choose()).toBeUndefined();
  rounds.set(current, [round(1n, TEN)]);
  expect((await choose())?.key).toBe(settleKey(current, 1));
  time += 600;
  await choose();
  expect([...problems]).toEqual([`settlement_late ${current.market} round 1`]);
});

it("settles before it opens, the oldest round first, on every market", async () => {
  time = TEN + HOUR;
  rounds.set(current, [round(1n, TEN)]);
  rounds.set(old, [round(1n, TEN - HOUR)]);
  const choose = actions();

  const first = await choose();
  expect(first).toMatchObject({
    key: settleKey(old, 1),
    call: { to: old.market, value: 40n },
    doneErrors: ["RoundNotOpen"],
    urgent: true,
  });
  delayed.add(settleKey(old, 1));
  expect((await choose())?.key).toBe(settleKey(current, 1));
  delayed.add(settleKey(current, 1));
  expect((await choose())?.key).toBe(openKey(TEN + 2 * HOUR));
});

it("does not settle a round that has not ended or has no prices yet", async () => {
  rounds.set(current, [round(1n, TEN)]);
  const choose = actions({});
  time = TEN + 3_299;
  expect(await choose()).toBeUndefined();
  time = TEN + 3_300;
  withoutPrices.add(1n);
  expect(await choose()).toBeUndefined();
  withoutPrices.clear();
  expect((await choose())?.key).toBe(settleKey(current, 1));
});

it("goes on with other rounds when the price source refuses the prices of one", async () => {
  time = TEN + HOUR;
  rounds.set(old, [round(1n, TEN - HOUR)]);
  rounds.set(current, [round(1n, TEN)]);
  withoutFee.add(old.market);
  const choose = actions();
  expect((await choose())?.key).toBe(settleKey(current, 1));
  await choose();
  expect(errors).toEqual([settleKey(old, 1)]);

  withoutFee.clear();
  time += 15;
  expect((await choose())?.key).toBe(settleKey(old, 1));
});

it("reports a round that is not settled 10 minutes after its end, until it is", async () => {
  rounds.set(current, [round(1n, TEN)]);
  withoutPrices.add(1n);
  const choose = actions({});
  time = TEN + 3_300 + 599;
  await choose();
  expect(problems.size).toBe(0);
  time += 1;
  await choose();
  expect([...problems]).toEqual([`settlement_late ${current.market} round 1`]);
  rounds.set(current, [round(1n, TEN, 2)]);
  await choose();
  expect(problems.size).toBe(0);
});

it("stops reading finished rounds after 5 minutes, but remembers their starts", async () => {
  rounds.set(current, [round(1n, TEN + HOUR, 3)]);
  const choose = actions();
  expect(await choose()).toBeUndefined();
  // Still read for 5 minutes: a reorganization can open them again.
  time += 300;
  await choose();
  reads = [];
  expect(await choose()).toBeUndefined();
  expect(reads).toEqual([[], []]);
});

it("fails when no market can be read, so that the loop knows", async () => {
  broken.add(old).add(current);
  await expect(actions()()).rejects.toThrow("no market");
});

const request = (changes: Partial<RoundRequest> = {}): RoundRequest => ({
  id: "first",
  chainId: 84532,
  market: old.market,
  template: "demo",
  start: BigInt(TEN + 120),
  ...changes,
});
const demo = (start: number): Round => ({ ...round(1n, start), end: BigInt(start + 300) });

it("opens a requested round on its own market, before the series, and records it", async () => {
  requests = [request()];
  const choose = actions();
  expect(await choose()).toMatchObject({
    key: `open:${old.market}:${TEN + 120}:300`,
    call: { to: old.market },
  });
  expect(results.size).toBe(0);

  // Its start passes before the worker looks again: the round is there all the same.
  time = TEN + 121;
  rounds.set(old, [demo(TEN + 120)]);
  expect((await choose())?.key).toBe(openKey(TEN + HOUR));
  expect(results.get("first")).toEqual({ state: "done", roundId: 1n });
});

it("fails a request that cannot be done, with the reason, and goes on with the next one", async () => {
  time = TEN + 120;
  requests = [
    request({ id: "late" }),
    request({ id: "unknown", market: `0x${"9".repeat(40)}` }),
    request({ id: "next", start: BigInt(TEN + 300) }),
  ];
  const choose = actions({});
  expect((await choose())?.key).toBe(`open:${old.market}:${TEN + 300}:300`);
  expect(results.get("late")).toEqual({ state: "failed", reason: "the start has passed" });
  expect(results.get("unknown")).toMatchObject({ state: "failed" });

  mistakes = ["organizer() is 0x1, expected 0x2"];
  expect(await choose()).toBeUndefined();
  expect(results.get("next")).toEqual({ state: "failed", reason: mistakes[0] });
});

it("opens no round on a market whose events and prices are not collected yet", async () => {
  requests = [request()];
  watched = [current];
  const choose = actions({});
  expect(await choose()).toBeUndefined();
  expect(results.size).toBe(0);

  watched.push(old);
  expect((await choose())?.key).toBe(`open:${old.market}:${request().start}:300`);
});

it("fails a request when its market is not found before the start", async () => {
  requests = [request()];
  watched = [current];
  time = Number(request().start);
  expect(await actions({})()).toBeUndefined();
  expect([...results.values()]).toEqual([{ state: "failed", reason: "the start has passed" }]);
});

it("keeps a request while its market cannot be read, also after the start, and never opens it late", async () => {
  requests = [request()];
  watched = [current];
  broken.add(old);
  const choose = actions({});
  const start = Number(request().start);
  // An earlier process may have opened the round, so a failed reading does not mean that there is none.
  for (time of [TEN, start, start + 31, start + 3_600]) expect(await choose()).toBeUndefined();
  expect(results.size).toBe(0);

  broken.clear();
  expect(await choose()).toBeUndefined();
  expect([...results.values()]).toEqual([{ state: "failed", reason: "the start has passed" }]);

  // The same, but the round is there.
  results.clear();
  rounds.set(old, [demo(start)]);
  time = start;
  await choose();
  expect([...results.values()]).toEqual([{ state: "done", roundId: 1n }]);
});

it("voids a hopeless round only after the void delay, and before it opens another one", async () => {
  rounds.set(old, [round(1n, TEN)]);
  withoutPrices.add(1n);
  hopeless.add(1n);
  const choose = actions();
  time = TEN + 3_300 + 21_599;
  await choose();
  expect(checked).toEqual([]);
  time += 1;
  expect(await choose()).toMatchObject({
    key: `void:${old.market}:1`,
    call: { to: old.market, value: 0n },
    doneErrors: ["RoundNotOpen"],
  });
});

it("settles instead of voiding while it has prices, and opens rounds while it has doubts", async () => {
  rounds.set(old, [round(1n, TEN)]);
  hopeless.add(1n);
  const choose = actions();
  time = TEN + 8 * HOUR;
  expect((await choose())?.key).toBe(settleKey(old, 1));
  expect(checked).toEqual([]);

  withoutPrices.add(1n);
  hopeless.clear();
  expect((await choose())?.key).toBe(openKey(TEN + 9 * HOUR));
  expect(checked).toEqual([1n]);
});

it("checks every overdue round in turn when the answers are slow", async () => {
  const ids = [1n, 2n, 3n, 4n, 5n];
  rounds.set(
    old,
    ids.map((id) => round(id, TEN + Number(id))),
  );
  withoutPrices = new Set(ids);
  checkTakes = 12;
  const choose = actions({});
  time = TEN + 8 * HOUR;
  for (let step = 0; step < 10; step++) {
    await choose();
    time += 3;
  }
  expect(checked).toEqual([...ids, ...ids]);
});

it("gives checks, voiding and opening their turn while many settlements keep failing", async () => {
  const ids = [1n, 2n, 3n, 4n, 5n, 6n, 7n];
  rounds.set(
    old,
    ids.map((id) => round(id, TEN + Number(id))),
  );
  const choose = actions();
  time = TEN + 8 * HOUR;
  const failures = new Map<string, { count: number; until: number }>();
  const step = async () => {
    delayed = new Set([...failures].filter(([, { until }]) => time < until).map(([key]) => key));
    const key = (await choose())?.key ?? "nothing";
    if (key.startsWith("settle:")) {
      // The pauses of the queue after an urgent action has failed.
      const count = (failures.get(key)?.count ?? 0) + 1;
      failures.set(key, { count, until: time + Math.min(5 * 2 ** (count - 1), 15) });
    }
    time += 3;
    return key;
  };

  const keys: string[] = [];
  for (let index = 0; index < 20; index++) keys.push(await step());
  expect(keys.slice(0, 7)).toEqual(ids.map((id) => settleKey(old, Number(id))));
  expect(checked).toEqual(ids);
  expect(keys).toContain(openKey(TEN + 9 * HOUR));
  // They are still tried again.
  expect(keys.slice(7).filter((key) => key.startsWith("settle:")).length).toBeGreaterThan(5);

  hopeless.add(6n);
  time += 60;
  const later: string[] = [];
  for (let index = 0; index < 7; index++) later.push(await step());
  expect(later).toContain(`void:${old.market}:6`);
});

it("gives every failed settlement its turn, so rounds that never succeed do not hold up the others", async () => {
  const ids = [1n, 2n, 3n, 4n];
  rounds.set(
    old,
    ids.map((id) => round(id, TEN + Number(id))),
  );
  const choose = actions({});
  // Before the void delay.
  time = TEN + 2 * HOUR;
  const pausedUntil = new Map<string, number>();
  const chosen: string[] = [];
  for (let step = 0; step < 100; step++) {
    delayed = new Set([...pausedUntil].filter(([, until]) => time < until).map(([key]) => key));
    const key = (await choose())?.key;
    if (key) {
      chosen.push(key);
      // The longest pause of the queue after an urgent action has failed.
      pausedUntil.set(key, time + 15);
    }
    time += 3;
  }
  const counts = ids.map((id) => chosen.filter((key) => key === settleKey(old, Number(id))).length);
  expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  expect(chosen.slice(4, 8)).toEqual(ids.map((id) => settleKey(old, Number(id))));
});

it("tries a new settlement before the ones that have failed", async () => {
  rounds.set(old, [round(1n, TEN)]);
  const choose = actions({});
  time = TEN + 3_300;
  expect((await choose())?.key).toBe(settleKey(old, 1));
  rounds.set(old, [round(1n, TEN), round(2n, TEN)]);
  expect((await choose())?.key).toBe(settleKey(old, 2));
  expect((await choose())?.key).toBe(settleKey(old, 1));
});

it("voids a round whose stored prices the contract refuses for good", async () => {
  rounds.set(old, [round(1n, TEN)]);
  hopeless.add(1n);
  const choose = actions({});
  time = TEN + 8 * HOUR;
  expect((await choose())?.key).toBe(settleKey(old, 1));
  // The queue has simulated it, sent nothing and pauses it.
  delayed.add(settleKey(old, 1));
  expect((await choose())?.key).toBe(`void:${old.market}:1`);
});

it("finishes a request at the first reading of its market, also when a settlement goes first", async () => {
  const start = Number(request().start);
  const other = Number(request().start) + 60;
  requests = [request({ id: "missed" }), request({ id: "opened", start: BigInt(other) })];
  // This round has ended and can be settled.
  rounds.set(current, [round(1n, TEN - HOUR)]);
  broken.add(old);
  const choose = actions({});
  time = start + 120;
  expect((await choose())?.key).toBe(settleKey(current, 1));
  expect(results.size).toBe(0);

  broken.clear();
  rounds.set(old, [demo(other)]);
  expect((await choose())?.key).toBe(settleKey(current, 1));
  expect(results.get("missed")).toEqual({ state: "failed", reason: "the start has passed" });
  expect(results.get("opened")).toEqual({ state: "done", roundId: 1n });
});

it("settles before it opens a requested round, which stays queued", async () => {
  requests = [request()];
  rounds.set(current, [round(1n, TEN - HOUR)]);
  const choose = actions({});
  expect((await choose())?.key).toBe(settleKey(current, 1));
  expect(results.size).toBe(0);
});
