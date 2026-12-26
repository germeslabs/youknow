import type { Deployment } from "@youknow/shared";
import { expect, it } from "vitest";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import type { ClosedEntry } from "./create-entry-look";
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
      finish: ({ entry }) => finished.push(entry.id),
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
