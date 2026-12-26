import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import { createClaims } from "#/features/rounds/usecases/create-claims";
import { createSqliteTransactionStore } from "#/features/transactions/adapters/sqlite-transaction-store";
import type { WalletChain } from "#/features/transactions/ports/chain";
import { createSender } from "#/features/transactions/usecases/create-sender";

const market = `0x${"a".repeat(40)}` as const;
const deployment = { chainId: 1, market, abi: 1 } as Deployment;

it("blocks a recovered claim after one mined revert and four refused simulations", async () => {
  await checkRecovery("refused");
});

it("never sends a sixth transaction after five mined reverts including the recovered claim", async () => {
  await checkRecovery("reverted");
});

async function checkRecovery(laterAttempts: "refused" | "reverted") {
  const db = openDatabase();
  const wallet = `0x${"b".repeat(40)}` as const;
  let time = 1_000_000;
  let isNodeReachable = false;
  let isRefused = false;
  let mined = 0;
  const receipts = new Map<string, { succeeded: boolean; blockNumber: bigint; logs: [] }>();
  const chain: WalletChain = {
    address: wallet,
    latestBlock: async () => ({ number: 100n + BigInt(mined), timestampMs: time, baseFee: 1n }),
    priorityFee: async () => 1n,
    transactionCount: async () => mined,
    balance: async () => 10n ** 18n,
    dataFee: async () => 0n,
    simulate: async () => (isRefused ? { rejectedWith: "Blocked" } : { gas: 100n }),
    sign: async ({ nonce }) => ({ signedBytes: `0x0${nonce}`, hash: `0xf${nonce}` }),
    signAgain: async () => undefined,
    broadcast: async (bytes) => {
      if (!isNodeReachable) throw new Error("the node does not answer");
      const hash = bytes.replace("0x0", "0xf");
      if (receipts.has(hash)) return;
      mined++;
      receipts.set(hash, { succeeded: false, blockNumber: 100n + BigInt(mined), logs: [] });
    },
    receipt: async (hash) => receipts.get(hash),
  };
  const problems: string[] = [];
  const events: string[] = [];
  /** What a started worker has: only the database and the chain are from before. */
  const start = () => {
    const claims = createClaims({
      entries: {
        look: async () => [
          {
            deployment,
            entry: { id: 1n, status: 2, sold: 0n, payoutClaimed: false } as Entry,
            round: { end: 1n, status: 2 } as Round,
          },
        ],
        finish: () => {},
        setIdle: () => {},
      },
      reader: {
        buyersOf: () => [],
        claimable: async () => [{ entryId: 1n, isPayoutReady: true, refunds: [] }],
      },
      reportProblem: (code, subject) => problems.push(`${code} ${subject}`),
      onError: (error) => {
        throw error;
      },
    });
    return createSender({
      chain,
      store: createSqliteTransactionStore({ db, chainId: 1, wallet, holdsLease: () => true }),
      problems: { report: () => {}, clear: () => {} },
      chooseAction: claims.chooseAction,
      onReverted: claims.onReverted,
      maxFeePerGas: 1_000n,
      now: () => time,
      sleep: async (ms) => void (time += ms),
      onEvent: (message) => events.push(message),
    });
  };

  await start()();
  isNodeReachable = true;
  const step = start();
  await step();
  expect(events.at(-1)).toBe("reverted");
  expect(mined).toBe(1);
  isRefused = laterAttempts === "refused";
  const refusals = () => events.filter((event) => event === "rejected before sending").length;
  for (let attempt = 2; attempt <= 5; attempt++) {
    expect(problems).toEqual([]);
    time += 600_000;
    await step();
    expect(mined + refusals()).toBe(attempt);
  }
  expect(problems).toEqual([`claim_blocked payout:${market}:1`]);
  time += 600_000;
  await step();
  expect(refusals()).toBe(isRefused ? 4 : 0);
  expect(mined).toBe(isRefused ? 1 : 5);
  db.close();
}
