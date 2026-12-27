import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { decodeFunctionData, multicall3Abi } from "viem";
import { beforeEach, expect, it } from "vitest";
import { type Entry, MULTICALL, type Round } from "#/platform/chain/read-rounds";
import { createLogger } from "#/platform/logging/logger";
import { createProblems, type ProblemBook } from "#/platform/problems/create-problems";
import { payOut, refund, type RoundAction } from "../domain/action";
import type { ClaimAnswer, ClaimQuestion, RefundState } from "../ports/claims";
import { createClaims } from "./create-claims";
import type { ClosedEntry } from "./create-entry-look";

type Hex = `0x${string}`;
const deployment: Deployment = {
  chainId: 84532,
  market: `0x${"a".repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: `0x${"b".repeat(40)}`,
  priceSource: `0x${"c".repeat(40)}`,
};
const alice: Hex = `0x${"1".repeat(40)}`;
const bob: Hex = `0x${"2".repeat(40)}`;
const SETTLED = 10_000;
const WINDOW = 3_600;

let time: number;
let found: ClosedEntry[];
let buyers: Hex[];
let refunds: Map<Hex, RefundState>;
let isPayoutReady: boolean;
let asked: ClaimQuestion[];
let finished: bigint[];
let isIdle: boolean | undefined;
let delayed: Set<string>;
let problems: string[];

beforeEach(() => {
  time = SETTLED;
  found = [closed()];
  buyers = [alice, bob];
  refunds = new Map([
    [alice, "ready"],
    [bob, "ready"],
  ]);
  isPayoutReady = true;
  asked = [];
  finished = [];
  isIdle = undefined;
  delayed = new Set();
  problems = [];
});

/** A sold entry with a score, in a settled round. */
function closed(entry: Partial<Entry> = {}, round: Partial<Round> = {}): ClosedEntry {
  return {
    deployment,
    entry: {
      id: 1n,
      roundId: 1n,
      seller: alice,
      status: 2,
      payoutClaimed: false,
      commitHash: "0x",
      sold: 2n,
      ...entry,
    },
    round: {
      id: 1n,
      start: 1_000n,
      end: 4_300n,
      revealWindow: BigInt(WINDOW),
      voidDelay: 21_600n,
      settledAt: BigInt(SETTLED),
      status: 2,
      benchmark: "0x",
      assets: [],
      ...round,
    },
  };
}

function claims(book?: ProblemBook) {
  const { chooseAction, onReverted } = createClaims({
    entries: {
      look: async () => found,
      finish: (items) => finished.push(...items.map(({ entry }) => entry.id)),
      setIdle: (value) => {
        isIdle = value;
      },
    },
    reader: {
      buyersOf: () => buyers,
      claimable: async (_, questions) => {
        asked = questions;
        return questions.map((question): ClaimAnswer => ({
          entryId: question.entryId,
          isPayoutReady,
          refunds: question.buyers.map((buyer) => ({
            buyer,
            state: refunds.get(buyer) ?? "not ready",
          })),
        }));
      },
    },
    reportProblem: (code, subject, isOpen, details) => {
      problems.push(`${code} ${subject}`);
      book?.set(code, subject, isOpen, details);
    },
    onError: (error) => {
      throw error;
    },
  });
  const next = () =>
    chooseAction({
      block: { number: 1n, timestampMs: time * 1_000 },
      isDelayed: (key) => delayed.has(key),
    });
  return Object.assign(next, { onReverted });
}
const payoutKey = (id = 1) => `payout:${deployment.market}:${id}`;
const refundKey = (buyer: Hex, id = 1) => `refund:${deployment.market}:${id}:${buyer}`;

/** The calls that a transaction with several claims makes. Every one of them must succeed. */
function callsOf(action: RoundAction | undefined) {
  if (action?.call.to !== MULTICALL) return undefined;
  const { args } = decodeFunctionData({ abi: multicall3Abi, data: action.call.data });
  return ((args?.[0] ?? []) as { target: Hex; allowFailure: boolean; callData: Hex }[]).map(
    ({ target, allowFailure, callData }) => {
      expect(target.toLowerCase()).toBe(deployment.market);
      expect(allowFailure).toBe(false);
      return callData;
    },
  );
}
/** The same after a restart, when a problem is already known. */
async function restarted() {
  problems = [];
  return separated();
}
/** After a refused transaction with several claims each of them goes alone. */
async function separated(book?: ProblemBook) {
  const next = claims(book);
  (await next())?.onRejected?.({ reason: "Error: Multicall3: call failed" });
  expect(problems).toEqual([]);
  return next;
}

it("sends the refunds and the payout of an entry together, the refunds first", async () => {
  const next = claims();
  const action = await next();
  expect(action).toMatchObject({ doneErrors: [], urgent: false });
  expect(callsOf(action)).toEqual([
    refund(deployment, 1n, alice).call.data,
    refund(deployment, 1n, bob).call.data,
    payOut(deployment, 1n).call.data,
  ]);
  expect((await claims()())?.key).toBe(action?.key);
});

it("puts at most 20 claims into one transaction, those of the oldest round first", async () => {
  buyers = [];
  found = Array.from({ length: 25 }, (_, index) =>
    closed({ id: BigInt(index + 1) }, { end: BigInt(100 - index) }),
  );
  const calls = callsOf(await claims()());
  expect(calls).toHaveLength(20);
  expect(calls?.[0]).toBe(payOut(deployment, 25n).call.data);
});

it("does not mix two markets in one transaction", async () => {
  buyers = [];
  const other = { ...deployment, market: bob };
  found = [closed(), { ...closed({ id: 2n }), deployment: other }, closed({ id: 3n })];
  expect(callsOf(await claims()())).toEqual([
    payOut(deployment, 1n).call.data,
    payOut(deployment, 3n).call.data,
  ]);
});

it("sends new claims together while the ones of a reverted transaction go alone", async () => {
  const next = claims();
  const first = await next();
  next.onReverted({ actionKey: first?.key ?? "", nonce: 1 });
  expect((await next())?.key).toBe(refundKey(alice));

  found = [closed(), closed({ id: 2n, sold: 0n }), closed({ id: 3n, sold: 0n })];
  expect(callsOf(await next())).toEqual([
    payOut(deployment, 2n).call.data,
    payOut(deployment, 3n).call.data,
  ]);
  expect(problems).toEqual([]);
});

it("sends one claim while the transaction with all of them has to wait", async () => {
  const next = claims();
  delayed.add((await next())?.key ?? "");
  expect((await next())?.key).toBe(refundKey(alice));
});

it("sends every refund and then the payout, and finishes the entry", async () => {
  const next = await separated();
  expect(await next()).toMatchObject({
    key: refundKey(alice),
    call: { to: deployment.market, value: 0n },
    doneErrors: ["RefundAlreadyClaimed"],
  });
  refunds.set(alice, "refunded");
  expect((await next())?.key).toBe(refundKey(bob));
  refunds.set(bob, "refunded");
  expect(await next()).toMatchObject({ key: payoutKey(), doneErrors: ["PayoutAlreadyClaimed"] });
  expect(finished).toEqual([]);

  isPayoutReady = false;
  found = [closed({ payoutClaimed: true })];
  expect(await next()).toBeUndefined();
  expect(finished).toEqual([1n]);
  expect(isIdle).toBe(true);
});

it("takes the oldest round first and passes over a claim that has just failed", async () => {
  found = [closed({ id: 2n }, { end: 9_000n }), closed()];
  const next = await separated();
  expect((await next())?.key).toBe(refundKey(alice));
  delayed.add(refundKey(alice));
  expect((await next())?.key).toBe(refundKey(bob));
});

it("does not ask about a sold entry before its reveal or the deadline", async () => {
  found = [closed({ status: 1 }), closed({ id: 2n, status: 1, sold: 0n })];
  const next = claims();
  time = SETTLED + WINDOW - 1;
  expect((await next())?.key).toBe(payoutKey(2));
  expect(asked).toEqual([{ entryId: 2n, buyers: [] }]);

  time += 1;
  await next();
  expect(asked.map(({ entryId }) => entryId)).toEqual([1n, 2n]);
});

it("keeps an unsold entry that is paid out until it has a score, unless the round was voided", async () => {
  isPayoutReady = false;
  found = [closed({ status: 1, sold: 0n, payoutClaimed: true })];
  await claims()();
  expect(finished).toEqual([]);

  found = [closed({ status: 1, sold: 0n, payoutClaimed: true }, { status: 3 })];
  await claims()();
  expect(finished).toEqual([1n]);
});

it("waits for buyers that the event reader has not found yet", async () => {
  isPayoutReady = false;
  buyers = [alice];
  refunds.set(alice, "refunded");
  found = [closed({ payoutClaimed: true })];
  await claims()();
  expect(finished).toEqual([]);
});

it("gives up after five failures also when transactions are mined and revert, until a restart", async () => {
  const next = await separated();
  for (let i = 0; i < 5; i++) {
    const action = await next();
    expect(action?.key).toBe(refundKey(alice));
    if (i === 0) action?.onRejected?.({ reason: "Blocked" });
    else next.onReverted({ actionKey: refundKey(alice), nonce: i });
    // The same nonce after a reorganization, and the transaction of something else.
    if (i === 1) next.onReverted({ actionKey: refundKey(alice), nonce: i });
    next.onReverted({ actionKey: "pay:1", nonce: 10 + i });
  }
  expect(problems).toEqual([`claim_blocked ${refundKey(alice)}`]);
  expect((await next())?.key).toBe(refundKey(bob));
  expect((await (await restarted())())?.key).toBe(refundKey(alice));
});

it("gives up on a buyer who cannot be paid after five rejections, and pays the others", async () => {
  using db = openDatabase();
  const book = createProblems({
    db,
    logger: createLogger({ level: "silent" }),
    now: () => time * 1_000,
  });
  const open = db.prepare("SELECT code, subject FROM worker_problems WHERE resolved_at IS NULL");
  const next = await separated(book);
  for (let i = 0; i < 5; i++) {
    const action = await next();
    expect(action?.key).toBe(refundKey(alice));
    expect(problems).toEqual([]);
    action?.onRejected?.({ reason: "Blocked" });
  }
  expect(open.all()).toEqual([{ code: "claim_blocked", subject: refundKey(alice) }]);
  const problem = `claim_blocked ${refundKey(alice)}`;
  expect(problems).toEqual([problem]);
  expect((await next())?.key).toBe(refundKey(bob));
  expect(problems).toEqual([problem, problem]);

  // The entry is still read, otherwise nobody would see that somebody else has paid.
  refunds.set(bob, "refunded");
  isPayoutReady = false;
  found = [closed({ payoutClaimed: true })];
  expect(await next()).toBeUndefined();
  expect(finished).toEqual([]);
  expect(open.all()).toHaveLength(1);

  refunds.set(alice, "refunded");
  for (let step = 0; step < 3; step++) {
    expect(await next()).toBeUndefined();
    expect(open.all()).toEqual([]);
  }
  expect(finished).toEqual([1n, 1n, 1n]);
});

it("closes the problem of a blocked payout when the seller has claimed it", async () => {
  using db = openDatabase();
  const book = createProblems({
    db,
    logger: createLogger({ level: "silent" }),
    now: () => time * 1_000,
  });
  const open = db.prepare("SELECT code, subject FROM worker_problems WHERE resolved_at IS NULL");
  refunds.set(alice, "refunded").set(bob, "refunded");
  const next = claims(book);
  for (let i = 0; i < 5; i++) (await next())?.onRejected?.({ reason: "Blocked" });
  expect(open.all()).toHaveLength(1);

  isPayoutReady = false;
  found = [closed({ payoutClaimed: true })];
  await next();
  expect(open.all()).toEqual([]);
});
