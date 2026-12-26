import type { Deployment } from "@youknow/shared";
import { beforeEach, expect, it } from "vitest";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import { createEntryLook } from "./create-entry-look";

const deployment = (digit: string) => ({ market: `0x${digit.repeat(40)}` }) as Deployment;
const [a, b] = [deployment("a"), deployment("b")];
const round = (id: bigint, status: number) => ({ id, status }) as Round;
const entry = (id: bigint, roundId: bigint) => ({ id, roundId }) as Entry;

let time: number;
let rounds: Round[];
let entries: Entry[];
let broken: Set<Deployment>;
let errors: string[];
let asked: { rounds: bigint[]; entries: bigint[] }[];

beforeEach(() => {
  time = 0;
  rounds = [round(1n, 2), round(2n, 1), round(3n, 3)];
  entries = [entry(1n, 1n), entry(2n, 2n), entry(3n, 3n)];
  broken = new Set();
  errors = [];
  asked = [];
});

const create = (deployments = [a]) =>
  createEntryLook({
    reader: {
      latestBlock: () => Promise.reject(new Error("not used")),
      roundCount: async (item) => {
        if (broken.has(item)) throw new Error("not a market");
        return BigInt(rounds.length);
      },
      entryCount: async () => BigInt(entries.length),
      rounds: async (_, ids) => {
        asked.push({ rounds: ids, entries: [] });
        return rounds.filter(({ id }) => ids.includes(id));
      },
      entries: async (_, ids) => {
        asked.at(-1)?.entries.push(...ids);
        return entries.filter(({ id }) => ids.includes(id));
      },
    },
    deployments,
    onError: (_, subject) => errors.push(subject),
    now: () => time,
  });
const ids = (found: { entry: Entry }[]) => found.map((item) => item.entry.id);

it("shows only entries of closed rounds, and stops reading what has been finished for 5 minutes", async () => {
  const look = create();
  let block = 0n;
  const lookAndFinish = async () => {
    const found = await look.look(++block);
    if (found[0]?.entry.id === 1n) look.finish(found[0]);
    return ids(found);
  };
  expect(await lookAndFinish()).toEqual([1n, 3n]);
  time = 299_000;
  expect(await lookAndFinish()).toEqual([1n, 3n]);
  expect(asked[1]).toEqual({ rounds: [1n, 2n, 3n], entries: [1n, 2n, 3n] });

  time = 300_000;
  await lookAndFinish();
  time = 303_000;
  expect(await lookAndFinish()).toEqual([3n]);
  expect(asked[3]).toEqual({ rounds: [2n], entries: [2n, 3n] });
});

it("reads on when a reorganization has undone the end of an entry or a round", async () => {
  const look = create();
  const [first] = await look.look(1n);
  if (first) look.finish(first);
  // The payout is gone: nobody finishes the entry this time.
  time = 299_000;
  await look.look(2n);
  time = 310_000;
  expect(ids(await look.look(3n))).toEqual([1n, 3n]);

  const other = create();
  time = 0;
  await other.look(1n);
  rounds = [round(1n, 1), round(2n, 1), round(3n, 3)];
  time = 10_000;
  expect(ids(await other.look(2n))).toEqual([3n]);
});

it("reads once a block, and pauses for 3 seconds after nothing was found to send", async () => {
  const look = create();
  await look.look(1n);
  await look.look(1n);
  expect(asked).toHaveLength(1);

  look.setIdle(true);
  time = 2_999;
  expect(await look.look(2n)).toEqual([]);
  time = 3_000;
  expect(ids(await look.look(3n))).toEqual([1n, 3n]);

  look.setIdle(false);
  time = 3_001;
  expect(ids(await look.look(4n))).toEqual([1n, 3n]);
  expect(asked).toHaveLength(3);
});

it("goes on with the other markets when one cannot be read, and fails when none can", async () => {
  broken.add(a);
  expect(ids(await create([a, b]).look(1n))).toEqual([1n, 3n]);
  expect(errors).toEqual([a.market]);
  await expect(create([a]).look(1n)).rejects.toThrow("no market");
});
