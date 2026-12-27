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
/** By default the chain has the same clock as the server. */
const block = (number: bigint, timestampMs = time) => ({ number, timestampMs });
const ids = (found: { entry: Entry }[]) => found.map((item) => item.entry.id);

it("shows only entries of closed rounds, and stops reading what has been finished for 5 minutes", async () => {
  const look = create();
  let number = 0n;
  const lookAndFinish = async () => {
    const found = await look.look(block(++number));
    look.finish(found.filter((item) => item.entry.id === 1n));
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
  look.finish((await look.look(block(1n))).slice(0, 1));
  // The payout is gone: the entry is not in the list this time.
  time = 299_000;
  await look.look(block(2n));
  look.finish([]);
  time = 310_000;
  expect(ids(await look.look(block(3n)))).toEqual([1n, 3n]);

  const other = create();
  time = 0;
  await other.look(block(1n));
  rounds = [round(1n, 1), round(2n, 1), round(3n, 3)];
  time = 10_000;
  expect(ids(await other.look(block(2n)))).toEqual([3n]);
});

it("does not start the 5 minutes again after a look in which nobody checked the entries", async () => {
  const look = create();
  look.finish(await look.look(block(1n)));
  // A payment was sent first, so the claims were not asked.
  time = 150_000;
  await look.look(block(2n));
  time = 300_000;
  look.finish(await look.look(block(3n)));
  time = 301_000;
  expect(await look.look(block(4n))).toEqual([]);
  expect(asked[3]).toEqual({ rounds: [2n], entries: [2n] });
});

it("does not start the 5 minutes again during the pause after an idle look", async () => {
  const look = create();
  const lookAndFinish = async (number: bigint) => {
    const found = await look.look(block(number));
    look.finish(found);
    look.setIdle(true);
    return ids(found);
  };
  await lookAndFinish(1n);
  time = 1_000;
  expect(await lookAndFinish(2n)).toEqual([]);
  time = 300_000;
  expect(await lookAndFinish(3n)).toEqual([1n, 3n]);
  time = 303_000;
  await lookAndFinish(4n);
  expect(asked[2]).toEqual({ rounds: [2n], entries: [2n] });
});

it("counts the 5 minutes in block time, because the chain can be slower than the server", async () => {
  const look = create();
  const lookAndFinish = async (number: bigint, serverS: number, chainS: number) => {
    time = serverS * 1_000;
    const found = await look.look(block(number, chainS * 1_000));
    look.finish(found);
    return ids(found);
  };
  await lookAndFinish(1n, 0, 0);
  await lookAndFinish(2n, 300, 241);
  // Both are still read, so a payout or a settlement that is undone now is noticed.
  expect(await lookAndFinish(3n, 304, 245)).toEqual([1n, 3n]);
  expect(asked[2]?.rounds).toEqual([1n, 2n, 3n]);
  await lookAndFinish(4n, 400, 300);
  expect(await lookAndFinish(5n, 404, 304)).toEqual([]);
});

it("starts the 5 minutes of an entry again when its round was open in between", async () => {
  const look = create();
  const lookAndFinish = async (number: bigint) => {
    time = Number(number) * 1_000;
    const found = await look.look(block(number));
    look.finish(found);
    return ids(found);
  };
  await lookAndFinish(3n);
  rounds = [round(1n, 1), round(2n, 1), round(3n, 3)];
  expect(await lookAndFinish(9n)).toEqual([3n]);
  rounds = [round(1n, 2), round(2n, 1), round(3n, 3)];
  await lookAndFinish(306n);
  expect(await lookAndFinish(309n)).toEqual([1n]);
});

it("reads again in the next step although the block has the same number", async () => {
  const look = create();
  expect(ids(await look.look(block(1n)))).toEqual([1n, 3n]);
  // A reorganization has replaced the block.
  rounds = [round(1n, 1), round(2n, 1), round(3n, 3)];
  expect(ids(await look.look(block(1n)))).toEqual([3n]);
});

it("reads once a step, and pauses for 3 seconds after nothing was found to send", async () => {
  const look = create();
  const first = block(1n);
  await look.look(first);
  await look.look(first);
  expect(asked).toHaveLength(1);

  look.setIdle(true);
  time = 2_999;
  expect(await look.look(block(2n))).toEqual([]);
  time = 3_000;
  expect(ids(await look.look(block(3n)))).toEqual([1n, 3n]);

  look.setIdle(false);
  time = 3_001;
  expect(ids(await look.look(block(4n)))).toEqual([1n, 3n]);
  expect(asked).toHaveLength(3);
});

it("goes on with the other markets when one cannot be read, and fails when none can", async () => {
  broken.add(a);
  expect(ids(await create([a, b]).look(block(1n)))).toEqual([1n, 3n]);
  expect(errors).toEqual([a.market]);
  await expect(create([a]).look(block(1n))).rejects.toThrow("no market");
});

it("fails when every attempted market fails even if another joins during the read", async () => {
  const deployments = [a];
  const look = create(deployments);
  broken.add(a);
  const pending = look.look(block(1n));
  deployments.push(b);
  await expect(pending).rejects.toThrow("no market");
  expect(errors).toEqual([a.market]);

  const found = await look.look(block(2n));
  expect(found.map((item) => item.deployment)).toEqual([b, b]);
  expect(ids(found)).toEqual([1n, 3n]);
});
