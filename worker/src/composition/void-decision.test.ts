import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import type { Round } from "#/platform/chain/read-rounds";
import type { PriceEvidence } from "#/features/rounds/ports/price-evidence";
import { createOrganizerActions } from "#/features/rounds/usecases/create-organizer-actions";
import { createVoidCheck } from "#/features/rounds/usecases/create-void-check";
import { createSqliteTransactionStore } from "#/features/transactions/adapters/sqlite-transaction-store";
import type { WalletChain } from "#/features/transactions/ports/chain";
import { createSender } from "#/features/transactions/usecases/create-sender";

const hex = (digit: string, length = 40) => `0x${digit.repeat(length)}` as const;
const deployment = { chainId: 1, market: hex("a"), abi: 1 } as Deployment;
const END = 4_300n;
const VOID_DELAY = 21_600n;

it("settles a round that has waited for cheaper gas, although the server calls its price late now", async () => {
  using db = openDatabase();
  const wallet = hex("b");
  let time = Number(END + VOID_DELAY) * 1_000;
  let baseFee = 10_000n;
  let status = 1;
  const sent: string[] = [];
  const receipts = new Map<string, { succeeded: boolean; blockNumber: bigint; logs: [] }>();
  const chain: WalletChain = {
    address: wallet,
    latestBlock: async () => ({ number: 100n, timestampMs: time, baseFee }),
    priorityFee: async () => 1n,
    transactionCount: async () => receipts.size,
    balance: async () => 10n ** 18n,
    dataFee: async () => 0n,
    simulate: async () => ({ gas: 100n }),
    sign: async ({ nonce }) => ({ signedBytes: `0x0${nonce}`, hash: `0xf${nonce}` }),
    signAgain: async () => undefined,
    broadcast: async (bytes) => {
      status = 2;
      const hash = bytes.replace("0x0", "0xf");
      receipts.set(hash, { succeeded: true, blockNumber: 100n, logs: [] });
    },
    receipt: async (hash) => receipts.get(hash),
  };
  const evidence: Record<string, PriceEvidence> = {
    "1000": { kind: "found", data: ["0x01"] },
    [String(END)]: { kind: "late" },
  };
  const loadPrices = () => ["0x02" as const];
  const settlementFee = async () => 1n;
  const problems = new Set<string>();
  const onError = (error: unknown) => {
    throw error;
  };
  const chooseAction = createOrganizerActions({
    reader: {
      latestBlock: () => Promise.reject(new Error("the queue gives the block")),
      roundCount: async () => 1n,
      rounds: async () => [
        {
          id: 1n,
          start: 1_000n,
          end: END,
          revealWindow: 3_600n,
          voidDelay: VOID_DELAY,
          settledAt: 0n,
          status,
          benchmark: hex("0", 64),
          assets: [hex("e", 64)],
        } satisfies Round,
      ],
      entryCount: async () => 0n,
      entries: async () => [],
    },
    loadPrices,
    settlementFee,
    voidCheck: createVoidCheck({
      loadPrices,
      findEvidence: async (_, second) => evidence[String(second)] ?? { kind: "unknown" },
      settlementFee,
      trial: { rejection: async () => undefined },
      savePrices: () => {},
      reportProblem: () => {},
      now: () => time,
    }),
    requests: { queued: () => [], finish: () => {} },
    findMistakes: async () => [],
    deployments: [deployment],
    watched: [deployment],
    current: deployment,
    reportProblem: () => {},
    onError,
    now: () => time,
  });
  const step = createSender({
    chain,
    store: createSqliteTransactionStore({ db, chainId: 1, wallet, holdsLease: () => true }),
    problems: { report: (code) => problems.add(code), clear: (code) => problems.delete(code) },
    chooseAction: async (state) => {
      const action = await chooseAction(state);
      if (action) sent.push(action.key);
      return action;
    },
    maxFeePerGas: 1_000n,
    now: () => time,
    sleep: async (ms) => void (time += ms),
    onEvent: () => {},
  });

  await step();
  expect([...problems]).toEqual(["gas_price_high"]);
  expect(receipts.size).toBe(0);

  baseFee = 1n;
  for (let index = 0; index < 5 && status === 1; index++) {
    time += 3_000;
    await step();
  }
  expect(status).toBe(2);
  expect(new Set(sent)).toEqual(new Set([`settle:${deployment.market}:1`]));
});
