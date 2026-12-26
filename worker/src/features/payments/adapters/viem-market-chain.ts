import { type Deployment, EntryStatus, RoundStatus, youKnowMarketAbis } from "@youknow/shared";
import { encodeFunctionData, type Log, parseAbi, parseEventLogs } from "viem";
import type { ChainClient } from "#/platform/chain/client";
import type { Hex, Payment } from "../domain/payment";
import type { MarketChain } from "../ports/market-chain";

const usdcAbi = parseAbi([
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
]);

export function createViemMarketChain(deps: {
  client: Pick<ChainClient, "getBlock" | "getBalance" | "readContract">;
  deployments: Deployment[];
  relayer: Hex | undefined;
}): MarketChain {
  const { client, deployments, relayer } = deps;

  const find = ({ chainId, market }: Payment) =>
    deployments.find((item) => item.chainId === chainId && item.market === market);

  function contractOf(payment: Payment) {
    const deployment = find(payment);
    if (!deployment) throw new Error(`${payment.market} is not in deployments.json`);
    return { address: deployment.market, abi: youKnowMarketAbis[deployment.abi], deployment };
  }

  return {
    knows: (payment) => find(payment) !== undefined,

    latestBlock: async () => {
      const block = await client.getBlock({ blockTag: "latest" });
      return { number: block.number, timestampMs: Number(block.timestamp) * 1000 };
    },

    relayerBalance: (blockNumber) => {
      if (!relayer) throw new Error("there is no relayer wallet");
      return client.getBalance({ address: relayer, blockNumber });
    },

    round: async (payment, blockNumber) => {
      const { address, abi } = contractOf(payment);
      const round = await client.readContract({
        address,
        abi,
        functionName: "getRound",
        args: [payment.roundId],
        blockNumber,
      });
      if (round.status === RoundStatus.None) return undefined;
      return { start: round.start, assetCount: round.assets.length };
    },

    entry: async (entryId, payment, blockNumber) => {
      const { address, abi } = contractOf(payment);
      const entry = await client.readContract({
        address,
        abi,
        functionName: "getEntry",
        args: [entryId],
        blockNumber,
      });
      if (entry.status === EntryStatus.None) return undefined;
      const { roundId, price, commitHash } = entry;
      return { roundId, seller: entry.seller.toLowerCase() as Hex, price, commitHash };
    },

    isAccounted: (payment, blockNumber) => {
      const { address, abi } = contractOf(payment);
      return client.readContract({
        address,
        abi,
        functionName: "accounted",
        args: [payment.from, payment.nonce],
        blockNumber,
      });
    },

    isUsed: (payment, blockNumber) =>
      client.readContract({
        address: contractOf(payment).deployment.usdc,
        abi: usdcAbi,
        functionName: "authorizationState",
        args: [payment.from, payment.nonce],
        blockNumber,
      }),

    encode: (payment) => {
      const { address: to, abi } = contractOf(payment);
      const { from, validAfter, validBefore, nonce, signature, order } = payment;
      const authorization = { from, validAfter, validBefore, nonce, signature };
      const data =
        order.kind === "commit"
          ? encodeFunctionData({
              abi,
              functionName: "commitForecastWithAuthorization",
              args: [
                payment.roundId,
                order.commitHash,
                order.price,
                order.collateral,
                authorization,
              ],
            })
          : encodeFunctionData({
              abi,
              functionName: "buyForecastWithAuthorization",
              args: [order.entryId, authorization],
            });
      return { to, data, value: 0n };
    },

    entryIn: (logs, payment) => {
      const { address, abi } = contractOf(payment);
      const ours = logs.filter((log) => log.address.toLowerCase() === address);
      const [committed] = parseEventLogs({
        abi,
        eventName: "ForecastCommitted",
        logs: ours as unknown as Log[],
      });
      return committed?.args.entryId;
    },
  };
}
