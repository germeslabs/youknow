import { type Deployment, hashForecast, youKnowMarketAbis } from "@youknow/shared";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { decodeFunctionData, type Hex } from "viem";
import { beforeEach, expect, it } from "vitest";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import { createSqliteForecasts } from "../adapters/sqlite-forecasts";
import { createEntryLook } from "./create-entry-look";
import { createRevealWatch } from "./create-reveal-watch";
import { createReveals } from "./create-reveals";

const deployment: Deployment = {
  chainId: 84532,
  market: `0x${"a".repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: `0x${"b".repeat(40)}`,
  priceSource: `0x${"c".repeat(40)}`,
};
const [alice, bob]: Hex[] = [`0x${"1".repeat(40)}`, `0x${"2".repeat(40)}`];
const salt: Hex = `0x${"5a".repeat(32)}`;
const SETTLED = 10_000;
const WINDOW = 3_600;

const round = (changes: Partial<Round> = {}): Round => ({
  id: 1n,
  start: 1_000n,
  end: 4_300n,
  revealWindow: BigInt(WINDOW),
  voidDelay: 21_600n,
  settledAt: BigInt(SETTLED),
  status: 2,
  benchmark: `0x${"0".repeat(64)}`,
  assets: [`0x${"e".repeat(64)}`, `0x${"f".repeat(64)}`],
  ...changes,
});

let db: SqliteDatabase;
let time: number;
let rounds: Round[];
let entries: Entry[];
let delayed: Set<string>;
let problems: Set<string>;
let skipped: string[];
let errors: unknown[];
let isReadable: boolean;

beforeEach(() => {
  db = openDatabase();
  time = SETTLED;
  rounds = [round()];
  entries = [];
  delayed = new Set();
  problems = new Set();
  skipped = [];
  errors = [];
  isReadable = true;
});

/** An entry, and the forecast that its seller gave to the site. */
function commit(
  id: number,
  options: {
    seller?: Hex;
    sold?: bigint;
    roundId?: bigint;
    probs?: number[];
    stored?: boolean;
  } = {},
): Entry {
  const { seller = alice ?? "0x", sold = 0n, roundId = 1n, probs = [6_200, 4_500] } = options;
  const commitHash = hashForecast({ roundId, seller, probs, salt });
  if (options.stored !== false) {
    db.prepare("INSERT INTO envelopes VALUES (84532, ?, ?, ?, ?, ?, ?, 1)").run(
      deployment.market,
      commitHash,
      String(roundId),
      seller,
      JSON.stringify(probs),
      salt,
    );
  }
  const entry: Entry = {
    id: BigInt(id),
    roundId,
    seller,
    status: 1,
    payoutClaimed: false,
    commitHash,
    sold,
  };
  entries.push(entry);
  return entry;
}

function reveals(deployments = [deployment]) {
  const reader = {
    latestBlock: async () => ({ number: BigInt(time), time: BigInt(time) }),
    roundCount: async (market: Deployment) => {
      if (market !== deployment) return 0n;
      if (!isReadable) throw new Error("the node does not answer");
      return BigInt(rounds.length);
    },
    rounds: async (_: Deployment, ids: bigint[]) => rounds.filter(({ id }) => ids.includes(id)),
    entryCount: async (market: Deployment) => (market === deployment ? BigInt(entries.length) : 0n),
    entries: async (_: Deployment, ids: bigint[]) => entries.filter(({ id }) => ids.includes(id)),
  };
  const common = {
    reader,
    deployments,
    onError: (error: unknown) => void errors.push(error),
    now: () => time * 1_000,
  };
  const forecasts = createSqliteForecasts(db);
  const { urgent, all } = createReveals({
    entries: createEntryLook(common),
    forecasts,
    onSkipped: (_, reason) => skipped.push(reason),
    onError: (error) => errors.push(error),
  });
  const watch = createRevealWatch({
    ...common,
    forecasts,
    reportProblem: (code, subject, isOpen) => {
      const problem = `${code} ${subject.split(" ").slice(1).join(" ")}`;
      if (isOpen) problems.add(problem);
      else problems.delete(problem);
    },
  });
  const at = (choose: typeof all) => () =>
    choose({
      block: { number: BigInt(time), timestampMs: time * 1_000 },
      isDelayed: (key) => delayed.has(key),
    });
  return { urgent: at(urgent), all: at(all), watch };
}
const key = (id: number) => `reveal:${deployment.market}:${id}`;

it("reveals the stored forecast of a settled round, sold entries first", async () => {
  commit(1);
  commit(2, { seller: bob ?? "0x", sold: 1n, probs: [8_000, 2_000] });
  const { all } = reveals();

  const action = await all();
  expect(action).toMatchObject({ key: key(2), doneErrors: ["AlreadyScored"], urgent: true });
  expect(
    decodeFunctionData({ abi: youKnowMarketAbis[1], data: action?.call.data ?? "0x" }),
  ).toEqual({ functionName: "revealForecast", args: [2n, [8_000, 2_000], salt] });
  delayed.add(key(2));
  expect((await all())?.key).toBe(key(1));
});

it("follows a reorganization that undoes a settlement or a reveal", async () => {
  const entry = commit(1);
  const { all } = reveals();
  entry.status = 2;
  expect(await all()).toBeUndefined();

  // The reveal is gone, and so is the settlement: now nothing may be sent.
  entry.status = 1;
  rounds = [round({ status: 1, settledAt: 0n })];
  time += 10;
  expect(await all()).toBeUndefined();

  rounds = [round()];
  time += 10;
  expect((await all())?.key).toBe(key(1));
});

it.each([
  ["is open", { status: 1, settledAt: 0n }],
  ["was voided", { status: 3, settledAt: 0n }],
  ["has a closed reveal window", { settledAt: BigInt(SETTLED - WINDOW) }],
])("never reveals when the round %s", async (_, changes) => {
  commit(1, { sold: 1n });
  rounds = [round(changes)];
  const { all, watch } = reveals();
  expect(await all()).toBeUndefined();
  await watch();
  expect(problems.size).toBe(0);
});

it("does not publish a forecast whose hash was copied by another seller", async () => {
  // Alice's round is still open. Bob has copied her hash into a round that is settled.
  rounds = [round(), round({ id: 2n, status: 1, settledAt: 0n })];
  const original = commit(1, { roundId: 2n, sold: 1n });
  entries.push({ ...original, id: 2n, roundId: 1n, seller: bob ?? "0x" });

  const first = reveals();
  expect(await first.all()).toBeUndefined();
  await first.watch();
  expect([...problems]).toEqual(["forecast_missing entry 2"]);

  problems.clear();
  entries = entries.map((entry) => ({ ...entry, sold: 0n }));
  const second = reveals();
  expect(await second.all()).toBeUndefined();
  await second.watch();
  expect(problems.size).toBe(0);
  expect(skipped).toEqual(["no matching forecast"]);
});

it("reports a sold entry that the server cannot reveal, and goes on with others", async () => {
  commit(1, { sold: 1n, stored: false });
  commit(2, { sold: 1n, probs: [6_000] });
  commit(3, { seller: bob ?? "0x" });
  const { all, watch } = reveals();
  expect((await all())?.key).toBe(key(3));
  await watch();
  expect([...problems]).toEqual(["forecast_missing entry 1", "forecast_missing entry 2"]);

  // The sellers have revealed them directly.
  entries = entries.map((entry) => ({ ...entry, status: 2 }));
  time += 3;
  expect(await all()).toBeUndefined();
  await watch();
  expect(problems.size).toBe(0);
});

it("says once that a broken row cannot be used, without its content", async () => {
  commit(1);
  db.prepare("UPDATE envelopes SET probs = '[6200, \"secret\"]'").run();
  const { all } = reveals();
  await all();
  time += 3;
  await all();
  expect(errors.map(String)).toEqual(["Error: a stored forecast has a wrong format"]);
});

it("does not reveal what an earlier block showed when a reorganization opens the round again", async () => {
  commit(1);
  const { all } = reveals();
  delayed.add(key(1));
  expect(await all()).toBeUndefined();

  rounds = [round({ status: 1, settledAt: 0n })];
  delayed.clear();
  time += 2;
  expect(await all()).toBeUndefined();
  time += 1;
  expect(await all()).toBeUndefined();
  rounds = [round()];
  time += 3;
  expect((await all())?.key).toBe(key(1));
});

it("reports the risk and a missing forecast although nobody asks for the next action", async () => {
  commit(1, { sold: 1n });
  commit(2, { seller: bob ?? "0x", sold: 1n, stored: false });
  commit(3, { probs: [6_000, 6_000], stored: false });
  const { watch } = reveals();
  await watch();
  expect([...problems]).toEqual(["forecast_missing entry 2"]);
  time = SETTLED + WINDOW / 2;
  await watch();
  expect([...problems].toSorted()).toEqual([
    "forecast_missing entry 2",
    "reveal_at_risk entry 1",
    "reveal_at_risk entry 2",
  ]);

  // Too late, and nothing more to warn about.
  time = SETTLED + WINDOW;
  await watch();
  expect(problems.size).toBe(0);
});

it("chooses nothing from a replaced block with the same number", async () => {
  commit(1);
  const { all } = reveals();
  delayed.add(key(1));
  expect(await all()).toBeUndefined();
  time += 4;
  const at = time;
  expect(await all()).toBeUndefined();
  rounds = [round({ status: 1, settledAt: 0n })];
  delayed.clear();
  time = at;
  expect(await all()).toBeUndefined();
});

it("closes an alert when the round is open again, but not when the market cannot be read", async () => {
  commit(1, { sold: 1n, stored: false });
  const { watch } = reveals();
  const missing = ["forecast_missing entry 1"];
  await watch();
  expect([...problems]).toEqual(missing);

  isReadable = false;
  await expect(watch()).rejects.toThrow("no market");
  expect([...problems]).toEqual(missing);

  isReadable = true;
  rounds = [round({ status: 1, settledAt: 0n })];
  await watch();
  expect(problems.size).toBe(0);

  rounds = [round()];
  await watch();
  expect([...problems]).toEqual(missing);
});

it("is urgent in the last quarter of the window, and at risk for a sold entry from the half", async () => {
  commit(1);
  commit(2, { seller: bob ?? "0x", sold: 1n });
  const { urgent, watch } = reveals();
  time = SETTLED + WINDOW / 2 - 1;
  await watch();
  expect(problems.size).toBe(0);
  time = SETTLED + (WINDOW * 3) / 4;
  expect(await urgent()).toBeUndefined();
  await watch();
  expect([...problems]).toEqual(["reveal_at_risk entry 2"]);
  time += 1;
  expect((await urgent())?.key).toBe(key(2));
});

it("keeps both alerts when only another market could be read", async () => {
  commit(1, { sold: 1n, stored: false });
  const other: Deployment = { ...deployment, market: `0x${"d".repeat(40)}` };
  const { watch } = reveals([deployment, other]);
  const alerts = ["forecast_missing entry 1", "reveal_at_risk entry 1"];
  time += WINDOW / 2;
  await watch();
  expect([...problems].toSorted()).toEqual(alerts);

  isReadable = false;
  rounds = [round({ status: 1, settledAt: 0n })];
  time += 10;
  await watch();
  expect([...problems].toSorted()).toEqual(alerts);

  isReadable = true;
  time += 10;
  await watch();
  expect(problems.size).toBe(0);
  rounds = [round({ settledAt: BigInt(time) })];
  time += WINDOW / 2;
  await watch();
  expect([...problems].toSorted()).toEqual(alerts);
});
