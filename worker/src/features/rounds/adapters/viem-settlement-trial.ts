import { youKnowMarketAbis } from "@youknow/shared";
import { BaseError, ContractFunctionRevertedError } from "viem";
import type { ChainClient } from "#/platform/chain/client";
import { pythErrors } from "#/platform/chain/pyth-errors";
import type { SettlementTrial } from "../ports/price-evidence";

export function createSettlementTrial(
  client: Pick<ChainClient, "simulateContract">,
  account: `0x${string}`,
): SettlementTrial {
  return {
    rejection: async ({ market, abi }, roundId, { start, end, fee }, blockNumber) => {
      try {
        await client.simulateContract({
          address: market,
          abi: [...youKnowMarketAbis[abi], ...pythErrors],
          functionName: "settleRound",
          args: [roundId, start, end],
          value: fee,
          account,
          blockNumber,
        });
        return undefined;
      } catch (error) {
        if (error instanceof BaseError) {
          const revert = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
          if (revert instanceof ContractFunctionRevertedError) {
            return revert.data?.errorName ?? revert.signature ?? "unnamed revert";
          }
        }
        // The full text holds kilobytes of price data.
        const reason = error instanceof BaseError ? error.shortMessage : String(error);
        throw new Error(`could not try the settlement: ${reason.slice(0, 300)}`);
      }
    },
  };
}
