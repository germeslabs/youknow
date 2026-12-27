import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { decodeFunctionData } from "viem";
import { expect, it } from "vitest";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import { type ClosedEntry, createEntryLook } from "./create-entry-look";
import { createMarks } from "./create-marks";

const deployment = { market: `0x${"a".repeat(40)}`, abi: 1 } as Deployment;
const DEADLINE = 13_600;
/** `status` of an entry: 1 has no score yet. `status` of a round: 2 is settled, 3 is voided. */
const item = (id: bigint, entryStatus: number, roundStatus: number): ClosedEntry => ({
  deployment,
  entry: { id, status: entryStatus } as Entry,
  round: {
    status: roundStatus,
    settledAt: roundStatus === 2 ? 10_000n : 0n,
    revealWindow: 3_600n,
  } as Round,
});

function marks(found: ClosedEntry[]) {
  const finished: bigint[] = [];
  const choose = createMarks({
    entries: {
      look: async () => found,
      finish: (items) => finished.push(...items.map(({ entry }) => entry.id)),
      setIdle: () => {},
    },
  });
  const at = (time: number, delayed: string[] = []) =>
    choose({
      block: { number: 1n, timestampMs: time * 1_000 },
      isDelayed: (key) => delayed.includes(key),
    });
  return { at, finished };
}
const key = (id: number) => `mark:${deployment.market}:${id}`;

it("marks an entry without a score from the reveal deadline, and not a second earlier", async () => {
  const { at } = marks([item(1n, 1, 2), item(2n, 1, 2)]);
  expect(await at(DEADLINE - 1)).toBeUndefined();
  expect(await at(DEADLINE)).toMatchObject({ key: key(1), doneErrors: ["AlreadyScored"] });
  expect((await at(DEADLINE, [key(1)]))?.key).toBe(key(2));
});

it("never marks an entry of a voided round or one that has a score", async () => {
  const { at, finished } = marks([item(1n, 1, 3), item(2n, 2, 2), item(3n, 3, 2)]);
  expect(await at(DEADLINE)).toBeUndefined();
  expect(finished).toEqual([1n, 2n, 3n]);
});

it("marks without a restart after reorganizations have undone the settlement and then the reveal", async () => {
  let { entry, round } = item(1n, 2, 2);
  let serverTime = 0;
  const choose = createMarks({
    entries: createEntryLook({
      reader: {
        latestBlock: () => Promise.reject(new Error("the queue gives the block")),
        roundCount: async () => 1n,
        entryCount: async () => 1n,
        rounds: async (_, ids) => (ids.length > 0 ? [{ ...round, id: 1n }] : []),
        entries: async (_, ids) => (ids.length > 0 ? [{ ...entry, roundId: 1n }] : []),
      },
      deployments: [deployment],
      onError: () => {},
      now: () => serverTime * 1_000,
    }),
  });
  const at = (seconds: number) => {
    // Let the idle pause expire even when consecutive blocks are only a second apart.
    serverTime = Math.max(seconds, serverTime + 3);
    const block = { number: BigInt(seconds), timestampMs: seconds * 1_000 };
    return choose({ block, isDelayed: () => false });
  };

  expect(await at(10_003)).toBeUndefined();
  round = { ...round, status: 1, settledAt: 0n };
  expect(await at(10_009)).toBeUndefined();
  round = { ...round, status: 2, settledAt: 10_303n };
  expect(await at(10_306)).toBeUndefined();
  entry = { ...entry, status: 1 };
  expect(await at(10_309)).toBeUndefined();

  const newDeadline = 13_903;
  expect(await at(DEADLINE)).toBeUndefined();
  expect(await at(newDeadline - 1)).toBeUndefined();
  const action = await at(newDeadline);
  expect(action).toMatchObject({ key: key(1), call: { to: deployment.market } });
  expect(
    decodeFunctionData({ abi: youKnowMarketAbis[1], data: action?.call.data ?? "0x" }),
  ).toEqual({ functionName: "markUnrevealed", args: [1n] });
});
