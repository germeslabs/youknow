import { youKnowMarketAbis } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import type { ChainClient } from "#/platform/chain/client";
import { MULTICALL, MULTICALL_BYTES } from "#/platform/chain/read-rounds";
import type { ClaimReader } from "../ports/claims";

/** `PurchaseStatus` in the contract. */
const REFUNDED = 2;

export function createClaimReader(
  client: Pick<ChainClient, "multicall">,
  db: SqliteDatabase,
): ClaimReader {
  // Without INDEXED BY, SQLite takes `events_by_account` to avoid a sort, and reads every event for each entry. With
  // 1,400 sold entries that blocked the worker for 33 seconds, longer than its lease.
  const selectBuyers = db.prepare(
    `SELECT DISTINCT account FROM events INDEXED BY events_by_entry
     WHERE chain_id = ? AND market = ? AND entry_id = ? AND name = 'ForecastBought' ORDER BY account`,
  );

  return {
    buyersOf: ({ chainId, market }, entryId) =>
      selectBuyers
        .all(chainId, market, String(entryId))
        .map((row) => String(row.account) as `0x${string}`),

    claimable: async (deployment, questions, blockNumber) => {
      if (questions.length === 0) return [];
      const contract = { address: deployment.market, abi: youKnowMarketAbis[deployment.abi] };
      const options = {
        allowFailure: false,
        batchSize: MULTICALL_BYTES,
        multicallAddress: MULTICALL,
        blockNumber,
      } as const;
      const pairs = questions.flatMap(({ entryId, buyers }) =>
        buyers.map((buyer) => ({ entryId, buyer })),
      );
      const [payouts, refunds, purchases] = await Promise.all([
        client.multicall({
          ...options,
          contracts: questions.map(
            ({ entryId }) =>
              ({ ...contract, functionName: "claimablePayout", args: [entryId] }) as const,
          ),
        }),
        pairs.length === 0
          ? []
          : client.multicall({
              ...options,
              contracts: pairs.map(
                ({ entryId, buyer }) =>
                  ({
                    ...contract,
                    functionName: "claimableRefund",
                    args: [entryId, buyer],
                  }) as const,
              ),
            }),
        pairs.length === 0
          ? []
          : client.multicall({
              ...options,
              contracts: pairs.map(
                ({ entryId, buyer }) =>
                  ({ ...contract, functionName: "purchaseOf", args: [entryId, buyer] }) as const,
              ),
            }),
      ]);
      const states = pairs.map(({ entryId, buyer }, index) => {
        const isReady = refunds[index]?.[0] === true;
        const isRefunded = purchases[index] === REFUNDED;
        const state = isReady ? "ready" : isRefunded ? "refunded" : "not ready";
        return { entryId, buyer, state } as const;
      });
      return questions.map(({ entryId }, index) => ({
        entryId,
        isPayoutReady: payouts[index]?.[0] === true,
        refunds: states
          .filter((item) => item.entryId === entryId)
          .map(({ buyer, state }) => ({ buyer, state })),
      }));
    },
  };
}
