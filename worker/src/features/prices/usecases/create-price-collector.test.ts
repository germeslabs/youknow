import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { zeroHash } from "viem";
import { beforeEach, expect, it } from "vitest";
import type { Round } from "#/platform/chain/read-rounds";
import { createSqlitePriceStore } from "../adapters/sqlite-price-store";
import type { Hex } from "../domain/price-set";
import type { PriceAnswer } from "../ports/price-server";
import { createPriceCollector } from "./create-price-collector";

const eth: Hex = `0x${"e".repeat(64)}`;
const deployment = (digit: string): Deployment => ({
  chainId: 84532,
  market: `0x${digit.repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: `0x${"b".repeat(40)}`,
  priceSource: `0x${"c".repeat(40)}`,
});
const START = 10_000;
const END = 13_300;
const round = (changes: Partial<Round> = {}): Round => ({
  id: 1n,
  start: BigInt(START),
  end: BigInt(END),
  revealWindow: 3_600n,
  voidDelay: 21_600n,
  settledAt: 0n,
  status: 1,
  benchmark: zeroHash,
  assets: [eth],
  ...changes,
});
const good = (feeds: readonly Hex[], second: number): PriceAnswer => ({
  kind: "prices",
  data: [`0x${second.toString(16).padStart(8, "0")}`],
  prices: feeds.map((feed) => ({
    feed,
    price: 1n,
    publishTime: second,
    prevPublishTime: second - 1,
  })),
});

let time: number;
let rounds: Round[];
let answer: typeof good;
let asked: number[];
let feedsAsked: Hex[];
let problems: Set<string>;
let errors: string[];

beforeEach(() => {
  time = START;
  rounds = [round()];
  answer = good;
  asked = [];
  feedsAsked = [];
  problems = new Set();
  errors = [];
});

function collector(deployments = [deployment("a")], broken?: string, db = openDatabase()) {
  const step = createPriceCollector({
    rounds: {
      latestBlock: async () => ({ number: 1n, time: BigInt(time) }),
      roundCount: async ({ market }) => {
        if (market === broken) throw new Error("the node does not answer");
        return BigInt(rounds.length);
      },
      rounds: async (_, ids) => rounds.filter(({ id }) => ids.includes(id)),
      entryCount: async () => 0n,
      entries: async () => [],
    },
    server: {
      latestTimes: async () => undefined,
      pricesAt: async (feeds, second) => {
        asked.push(second);
        feedsAsked = [...feeds];
        return answer(feeds, second);
      },
    },
    store: createSqlitePriceStore(db),
    deployments,
    reportProblem: (code, subject, isOpen) => {
      const problem = `${code}: ${subject.replace(/^0x\w+ /, "")}`;
      if (isOpen) problems.add(problem);
      else problems.delete(problem);
    },
    onError: (_, market) => errors.push(market),
    onStored: () => {},
    now: () => time * 1_000,
  });
  const stored = () =>
    db.prepare("SELECT boundary, second, data FROM price_updates ORDER BY second").all();
  return { step, stored };
}

it("gets the prices of the start and the end once each, as soon as they have passed", async () => {
  const { step, stored } = collector();
  time = START - 1;
  await step();
  expect(asked).toEqual([]);

  for (time of [START, START + 3, END - 1, END, END + 3]) await step();
  expect(asked).toEqual([START, END]);
  expect(stored()).toEqual([
    { boundary: "start", second: START, data: '["0x00002710"]' },
    { boundary: "end", second: END, data: '["0x000033f4"]' },
  ]);
});

it("asks for the price of the benchmark, unless it is the dollar", async () => {
  const other: Hex = `0x${"b".repeat(64)}`;
  rounds = [round({ benchmark: other })];
  await collector().step();
  expect(feedsAsked).toEqual([eth, other]);
});

it("gets nothing for a round that is settled or voided", async () => {
  rounds = [round({ status: 2 }), round({ id: 2n, status: 3 })];
  time = END;
  await collector().step();
  expect(asked).toEqual([]);
});

it("gets the prices again when a reorganization moves the round or changes its feeds", async () => {
  const db = openDatabase();
  const { step, stored } = collector(undefined, undefined, db);
  await step();
  rounds = [round({ start: BigInt(START + 100) })];
  time = START + 200;
  await step();
  expect(asked).toEqual([START, START + 100]);
  expect(stored()).toHaveLength(1);

  const other: Hex = `0x${"b".repeat(64)}`;
  rounds = [round({ start: BigInt(START + 100), benchmark: other })];
  // Also after a restart.
  await collector(undefined, undefined, db).step();
  expect(feedsAsked).toEqual([eth, other]);
  expect(asked).toHaveLength(3);
});

it("does not wait with new feeds because the old ones had no price", async () => {
  const { step, stored } = collector();
  answer = (feeds, second) => ({
    kind: "prices",
    data: ["0x01"],
    prices: feeds.map((feed) => ({
      feed,
      price: 1n,
      publishTime: second + 61,
      prevPublishTime: second - 1,
    })),
  });
  time = START + 70;
  await step();
  expect([...problems]).toEqual(["price_missing: round 1 start"]);

  rounds = [round({ assets: [`0x${"b".repeat(64)}`] })];
  answer = good;
  time += 3;
  await step();
  expect(asked).toEqual([START, START]);
  expect(stored()).toHaveLength(1);
  expect(problems.size).toBe(0);
});

it("goes on with a round that a reorganization has opened again", async () => {
  const { step } = collector();
  rounds = [round({ status: 2 })];
  time = END;
  await step();
  rounds = [round()];
  await step();
  expect(asked).toEqual([START, END]);
});

it("writes nothing after the step has ended, also when one write fails", async () => {
  const db = openDatabase();
  const { step, stored } = collector(undefined, undefined, db);
  db.exec(`CREATE TRIGGER broken BEFORE INSERT ON price_updates WHEN NEW.boundary = 'start'
    BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  const { promise, resolve } = Promise.withResolvers<void>();
  const slow = (feeds: readonly Hex[], second: number) =>
    second === END ? promise.then(() => good(feeds, second)) : good(feeds, second);
  answer = slow as typeof good;
  time = END;
  let hasEnded = false;
  const running = step().catch(() => {
    hasEnded = true;
  });
  await new Promise((done) => setTimeout(done, 10));
  expect(hasEnded).toBe(false);

  resolve();
  await running;
  expect(hasEnded).toBe(true);
  expect(stored()).toMatchObject([{ boundary: "end" }]);
});

it("reports a rejected key at once, waits a minute, and is content after the key works", async () => {
  const { step, stored } = collector();
  answer = () => ({ kind: "key rejected", reason: "Hermes answered 403" });
  await step();
  expect([...problems]).toEqual(["pyth_key_rejected: round 1 start"]);

  answer = good;
  time += 59;
  await step();
  expect(stored()).toEqual([]);
  time += 1;
  await step();
  expect(stored()).toHaveLength(1);
  expect(problems.size).toBe(0);
});

it("reports an outage only after three minutes without a useful answer", async () => {
  const { step } = collector();
  answer = () => ({ kind: "unavailable", reason: "Hermes answered 503" });
  await step();
  time += 179;
  await step();
  expect(problems.size).toBe(0);
  time += 60;
  await step();
  expect([...problems]).toEqual(["pyth_unavailable: round 1 start"]);
});

it("does not store a price that the contract would refuse, and reports it", async () => {
  const { step, stored } = collector();
  answer = (feeds, second) => {
    const prices = feeds.map((feed) => ({
      feed,
      price: 1n,
      publishTime: second + 61,
      prevPublishTime: second - 1,
    }));
    return { kind: "prices", data: ["0x00"], prices };
  };
  await step();
  expect(stored()).toEqual([]);
  expect([...problems]).toEqual(["price_missing: round 1 start"]);
});

it("does not call a price missing because the server answered for another second", async () => {
  const { step, stored } = collector();
  answer = (feeds, second) => good(feeds, second + 1);
  await step();
  expect(stored()).toEqual([]);
  expect(problems.size).toBe(0);
});

it("forgets the problems of a round that is no longer open", async () => {
  const { step } = collector();
  time = START + 301;
  answer = () => ({ kind: "not found" });
  await step();
  expect([...problems]).toEqual(["price_missing: round 1 start"]);

  rounds = [round({ status: 3 })];
  await step();
  expect(problems.size).toBe(0);
});

it("fails when the only market it tried fails, although another one was added meanwhile", async () => {
  const deployments = [deployment("a")];
  const { step } = collector(deployments, deployment("a").market);
  const running = step();
  deployments.push(deployment("d"));
  await expect(running).rejects.toThrow("The prices of no market could be collected");
  expect(asked).toEqual([]);

  await step();
  expect(asked).toEqual([START]);
});

it("goes on with the other markets when one cannot be read, and fails when none can", async () => {
  const [a, b] = [deployment("a"), deployment("b")];
  const { step, stored } = collector([a, b], a.market);
  await step();
  expect(stored()).toHaveLength(1);
  expect(errors).toEqual([a.market]);

  await expect(collector([a], a.market).step()).rejects.toThrow("no market");
});
