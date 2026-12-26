import { BaseError, parseAbi } from "viem";
import type { ChainClient } from "#/platform/chain/client";
import type { SettlementFeeFn } from "../ports/prices";

const priceSourceAbi = parseAbi(["function updateFee(bytes[]) view returns (uint256)"]);

export function createSettlementFee(client: Pick<ChainClient, "readContract">): SettlementFeeFn {
  return async ({ priceSource }, { start, end }, blockNumber) => {
    const read = (updateData: `0x${string}`[]) =>
      client.readContract({
        address: priceSource,
        abi: priceSourceAbi,
        functionName: "updateFee",
        args: [updateData],
        blockNumber,
      });
    try {
      const [startFee, endFee] = await Promise.all([read(start), read(end)]);
      return startFee + endFee;
    } catch (error) {
      // The full text holds kilobytes of price data.
      const reason = error instanceof BaseError ? error.shortMessage : String(error);
      throw new Error(`could not read the fee of the price source: ${reason.slice(0, 300)}`);
    }
  };
}
