import type { Deployment } from "@youknow/shared";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSqliteEventStore } from "../adapters/sqlite-event-store";
import { describeArguments, type MarketEvent } from "../domain/event";
import type { EventSource } from "../ports/event-source";
import { createEventReader } from "./create-event-reader";

const deployment = (digit: string, deployBlock = 1_000): Deployment => ({
  chainId: 84532,
  market: `0x${digit.repeat(40)}`,
  abi: 1,
  deployBlock,
  usdc: "0xusdc",
  priceSource: "0xprices",
});
const market = deployment("a");

/** A chain in memory. Its clock is the clock of the worker too: five blocks a second. */
let chain: { latest: number; events: MarketEvent[]; time: number };
let db: SqliteDatabase;
let source: { [Name in keyof EventSource]: ReturnType<typeof vi.fn<EventSource[Name]>> };
const reportProblem = vi.fn();
const onError = vi.fn();

beforeEach(() => {
  chain = { latest: 1_100, events: [], time: 1_800_000_000 };
  db = openDatabase();
  source = {
    getLatestBlock: vi.fn(async () => ({ number: chain.latest, time: chain.time })),
    getEvents: vi.fn(async (_, { from, to }) =>
      chain.events.filter(({ blockNumber }) => blockNumber >= from && blockNumber <= to),
    ),
  };
  reportProblem.mockReset();
  onError.mockReset();
});
afterEach(() => db.close());

let clockAhead = 0;
beforeEach(() => {
  clockAhead = 0;
});
const createStep = (deployments = [market]) =>
  createEventReader({
    source,
    store: createSqliteEventStore(db),
    deployments,
    reportProblem,
    onError,
    now: () => chain.time * 1_000 + clockAhead,
  });

const bought = (blockNumber: number, tx: string): MarketEvent => ({
  blockNumber,
  blockTime: 1,
  txHash: tx,
  logIndex: 0,
  name: "ForecastBought",
  ...describeArguments({ roundId: 1n, entryId: 2n, buyer: "0xB0B", price: 5n, sold: 1n }),
});
const pass = (seconds: number) => {
  chain.time += seconds;
  chain.latest += seconds * 5;
};
const stored = () =>
  db
    .prepare("SELECT tx_hash, block_number FROM events ORDER BY block_number, log_index")
    .all()
    .map((row) => `${String(row.tx_hash)}@${String(row.block_number)}`);
const cursor = () => db.prepare("SELECT block_number FROM cursors").get()?.block_number;
const ranges = () => source.getEvents.mock.calls.map(([, range]) => [range.from, range.to]);

it("starts at the deployment, then reads only new blocks", async () => {
  chain.events = [bought(999, "before"), bought(1_000, "first"), bought(1_105, "second")];
  const step = createStep();

  await step();
  expect(stored()).toEqual(["first@1000"]);
  pass(10);
  await step();

  expect(stored()).toEqual(["first@1000", "second@1105"]);
  expect(ranges()).toEqual([
    [1_000, 1_100],
    [1_101, 1_150],
  ]);
  expect(cursor()).toBe(1_150);
});

it("reads the last 1,500 blocks again after a minute, and corrects a reorganized chain", async () => {
  chain.latest = 5_000;
  chain.events = [bought(4_000, "stays"), bought(4_500, "moves"), bought(4_900, "disappears")];
  const step = createStep();
  await step();

  chain.events = [bought(4_000, "stays"), bought(5_100, "moves"), bought(4_950, "appears")];
  pass(60);
  await step();

  expect(stored()).toEqual(["stays@4000", "appears@4950", "moves@5100"]);
  expect(ranges().slice(-2)).toEqual([
    [3_501, 5_000],
    [5_001, 5_300],
  ]);
});

it("reads the last blocks again after a restart", async () => {
  await createStep()();
  source.getEvents.mockClear();
  await createStep()();
  expect(ranges()).toEqual([[1_000, 1_100]]);
});

it("repeats a failed re-read before it moves on", async () => {
  chain.latest = 5_000;
  await createStep()();
  source.getEvents.mockClear();

  const step = createStep();
  source.getEvents.mockRejectedValueOnce(new Error("timeout"));
  await expect(step()).rejects.toThrow("No market could be read");
  pass(10);
  await step();

  expect(ranges()).toEqual([
    [3_501, 5_000],
    [3_501, 5_000],
    [5_001, 5_050],
  ]);
});

it("stores an event once when it moved to a later block between two re-reads", async () => {
  chain.events = [bought(1_090, "moves")];
  const step = createStep();
  await step();

  chain.events = [bought(1_120, "moves")];
  pass(10);
  await step();

  expect(stored()).toEqual(["moves@1120"]);
});

it("stores a moved event once when its place among the logs of the block changes too", async () => {
  const [first, second] = [bought(1_090, "moves"), { ...bought(1_090, "moves"), logIndex: 1 }];
  chain.events = [first, second, bought(1_091, "stays")];
  const step = createStep();
  await step();

  chain.events = [
    bought(1_091, "stays"),
    { ...first, blockNumber: 1_120, logIndex: 4 },
    { ...second, blockNumber: 1_120, logIndex: 5 },
  ];
  pass(10);
  await step();

  expect(stored()).toEqual(["stays@1091", "moves@1120", "moves@1120"]);
});

it("keeps the events of another market from the same transaction", async () => {
  const other = deployment("b");
  source.getEvents.mockImplementation(async (from) => [
    { ...bought(1_050, "both"), logIndex: from === market ? 0 : 1 },
  ]);
  await createStep([market, other])();
  expect(stored()).toEqual(["both@1050", "both@1050"]);
});

it("changes nothing when a part fails, keeps the parts before it, and continues from there", async () => {
  chain.latest = 4_500;
  chain.events = [bought(1_200, "a"), bought(3_000, "b"), bought(4_400, "c")];
  const step = createStep();
  source.getEvents
    .mockImplementationOnce(source.getEvents.getMockImplementation()!)
    .mockRejectedValueOnce(new Error("limit"));

  await expect(step()).rejects.toThrow("No market could be read");
  expect(stored()).toEqual(["a@1200"]);
  expect(cursor()).toBe(2_499);

  await step();
  expect(stored()).toEqual(["a@1200", "b@3000", "c@4400"]);
});

it("stops taking parts after 9 seconds, and moves on in the next step although the node is slow", async () => {
  chain.latest = 100_000;
  const fast = source.getEvents.getMockImplementation()!;
  source.getEvents.mockImplementation(async (...args) => {
    clockAhead += 9_000;
    return fast(...args);
  });
  const step = createStep();

  await step();
  expect(ranges()).toEqual([[1_000, 2_499]]);
  expect(db.prepare("SELECT caught_up_to FROM cursors").get()).toEqual({ caught_up_to: null });
  await step();
  expect(ranges().at(-1)).toEqual([2_500, 3_999]);
});

it("deletes nothing when the node is behind the cursor", async () => {
  chain.latest = 3_000;
  chain.events = [bought(2_990, "new")];
  const step = createStep();
  await step();
  const caughtUpTo = () => db.prepare("SELECT caught_up_to FROM cursors").get()?.caught_up_to;
  const before = caughtUpTo();

  // This node still has the transaction in an older block, or in one that was dropped.
  chain.latest = 2_900;
  chain.time -= 20;
  chain.events = [{ ...bought(2_890, "new"), logIndex: 4 }];
  clockAhead = 10_000;
  await step();

  expect(stored()).toEqual(["new@2990"]);
  expect(cursor()).toBe(3_000);
  expect(caughtUpTo()).toBe(before);

  // The end is read again as soon as a node has it, not only after a minute.
  clockAhead = 20_000;
  chain.latest = 3_000;
  chain.events = [bought(2_990, "other")];
  await step();
  expect(stored()).toEqual(["other@2990"]);
});

it("builds the same rows again after they are deleted", async () => {
  chain.events = [bought(1_010, "a"), bought(1_050, "b")];
  const step = createStep();
  await step();
  const rows = db.prepare("SELECT * FROM events").all();

  db.exec("DELETE FROM events; DELETE FROM cursors");
  await step();

  expect(db.prepare("SELECT * FROM events").all()).toEqual(rows);
});

it("saves nothing of a part when one of its events cannot be saved", async () => {
  chain.events = [bought(1_010, "a")];
  const step = createStep();
  await step();
  const good = chain.events;

  pass(60);
  const broken = { ...bought(1_030, "c"), name: null as unknown as string };
  chain.events = [bought(1_020, "b"), broken];
  await expect(step()).rejects.toThrow("No market could be read");
  expect(stored()).toEqual(["a@1010"]);
  expect(cursor()).toBe(1_100);

  chain.events = good;
  await step();
  expect(cursor()).toBe(1_400);
});

it("starts over when the rows are deleted while it waits for the node", async () => {
  chain.events = [bought(1_010, "a"), bought(1_120, "b")];
  const step = createStep();
  await step();
  pass(10);
  const read = source.getEvents.getMockImplementation()!;
  source.getEvents.mockImplementationOnce(async (...args) => {
    db.exec("DELETE FROM events; DELETE FROM cursors");
    return read(...args);
  });

  await expect(step()).rejects.toThrow("No market could be read");
  expect(stored()).toEqual([]);
  await step();

  expect(stored()).toEqual(["a@1010", "b@1120"]);
});

it("reads the other deployments when one fails, and reports the failure without failing the step", async () => {
  const broken = deployment("b");
  const read = source.getEvents.getMockImplementation()!;
  source.getEvents.mockImplementation(async (target, range) => {
    if (target === broken) throw new Error("broken");
    return read(target, range);
  });
  chain.events = [bought(1_010, "a")];

  await createStep([broken, market])();
  expect(stored()).toEqual(["a@1010"]);
  expect(onError).toHaveBeenCalledExactlyOnceWith(new Error("broken"), broken.market);

  source.getEvents.mockRejectedValue(new Error("the node is down"));
  await expect(createStep([broken, market])()).rejects.toThrow("No market could be read");
});

it("fails when the only market it tried fails, although another one was added meanwhile", async () => {
  const added = deployment("c");
  const deployments = [market];
  const step = createStep(deployments);
  source.getLatestBlock.mockImplementationOnce(async () => {
    deployments.push(added);
    throw new Error("timeout");
  });
  await expect(step()).rejects.toThrow("No market could be read");

  await step();
  expect(source.getEvents.mock.calls.map(([item]) => item)).toEqual([market, added]);
});

it("reports when the node or the reader is more than a minute behind", async () => {
  const step = createStep();
  await step();
  expect(reportProblem).toHaveBeenCalledWith("rpc_behind", market.market, false);
  expect(reportProblem).toHaveBeenCalledWith("events_behind", market.market, false);

  clockAhead = 61_000;
  await step();
  expect(reportProblem).toHaveBeenCalledWith("rpc_behind", market.market, true);
  expect(reportProblem).toHaveBeenCalledWith("events_behind", market.market, true);

  reportProblem.mockReset();
  source.getLatestBlock.mockRejectedValueOnce(new Error("timeout"));
  await expect(step()).rejects.toThrow("No market could be read");
  expect(reportProblem.mock.calls).toEqual([["events_behind", market.market, true]]);
});

it("does nothing without deployments", async () => {
  await createStep([])();
  expect(source.getLatestBlock).not.toHaveBeenCalled();
});
