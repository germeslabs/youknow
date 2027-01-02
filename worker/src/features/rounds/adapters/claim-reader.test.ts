import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeFunctionResult,
  type Hex,
  multicall3Abi,
} from "viem";
import { expect, it, vi } from "vitest";
import { createClaimReader } from "./claim-reader";

const deployment = { chainId: 1, market: `0x${"a".repeat(40)}`, abi: 1 } as Deployment;

it("splits a long list of claims into requests that a node accepts", async () => {
  const sizes: number[] = [];
  const blocks = new Set<string>();
  const client = createPublicClient({
    transport: custom({
      request: async ({ params }: { params: [{ data: Hex }, string] }) => {
        const [{ data }, block] = params;
        const { args } = decodeFunctionData({ abi: multicall3Abi, data });
        const calls = args?.[0] ?? [];
        sizes.push(data.length);
        blocks.add(block);
        // Every answer is (true, 1). `purchaseOf` reads only the first word: bought and not refunded.
        const returnData: Hex = `0x${"1".padStart(64, "0").repeat(2)}`;
        return encodeFunctionResult({
          abi: multicall3Abi,
          functionName: "aggregate3",
          result: Array.from(calls as unknown[], () => ({ success: true, returnData })),
        });
      },
    }),
  });
  using db = openDatabase();
  const buyers = Array.from({ length: 5 }, (_, index): Hex => `0x${String(index + 1).repeat(40)}`);
  const questions = Array.from({ length: 1_000 }, (_, index) => ({
    entryId: BigInt(index + 1),
    buyers,
  }));

  const answers = await createClaimReader(client, db).claimable(deployment, questions, 7n);

  expect(Math.max(...sizes)).toBeLessThan(500_000);
  expect(blocks).toEqual(new Set(["0x7"]));
  expect(answers).toHaveLength(1_000);
  expect(answers.at(-1)).toEqual({
    entryId: 1_000n,
    isPayoutReady: true,
    refunds: buyers.map((buyer) => ({ buyer, state: "ready" })),
  });
});

it("finds the buyers of an entry without reading the events of the other entries", () => {
  using db = openDatabase();
  const insert = db.prepare(
    `INSERT INTO events (chain_id, market, block_number, block_time, tx_hash, log_index, name, entry_id, account, data)
     VALUES (1, ?, 1, 1, '0x1', ?, ?, ?, ?, '{}')`,
  );
  const rows = [
    ["ForecastBought", "1", "0xb"],
    ["ForecastBought", "1", "0xa"],
    ["ForecastBought", "1", "0xb"],
    ["RefundClaimed", "1", "0xc"],
    ["ForecastBought", "2", "0xd"],
  ] as const;
  for (const [index, [name, entryId, account]] of rows.entries()) {
    insert.run(deployment.market, index, name, entryId, account);
  }
  const prepare = vi.spyOn(db, "prepare");
  const reader = createClaimReader(createPublicClient({ transport: custom({ request }) }), db);

  expect(reader.buyersOf(deployment, 1n)).toEqual(["0xa", "0xb"]);

  const [sql = ""] = prepare.mock.calls[0] ?? [];
  const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(1, deployment.market, "1");
  expect(plan[0]?.detail).toContain("entry_id=?");
});

const request = () => Promise.reject(new Error("no request expected"));
