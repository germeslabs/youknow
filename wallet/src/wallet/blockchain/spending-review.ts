import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { erc20Abi, parseAbiItem, type PublicClient, type Transport } from "viem";
import type { baseSepolia } from "viem/chains";
import { ok, refuse, type Result } from "#/contracts/public";
import type { ChainHead } from "#/contracts/service";
import type { Hex } from "#/security/hex";
import { findFirstBlock } from "./first-block";

type ChainClient = PublicClient<Transport, typeof baseSepolia>;

/** Block times in Unix seconds, both ends included. */
export type Span = { from: bigint; until: bigint };
export type SpendingReview = "clear" | "unexplained";

/** The public node gives events of at most this many blocks at once. */
const MAX_BLOCKS = 200n;

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

/**
 * Whether every payment of the address in this span bought a forecast on a market that we know. Read from the chain alone.
 *
 * Money that left in any other way is `unexplained`, also when it was sent back later: a person has to look. Transfers of
 * nothing do not count, because anybody can write one in the name of any address.
 */
export async function readSpendingReview(
  client: ChainClient,
  { usdc, markets }: { usdc: Hex; markets: readonly Deployment[] },
  address: Hex,
  { from, until }: Span,
  safe: ChainHead,
): Promise<Result<SpendingReview>> {
  // Several blocks can have the same time, so only a later one shows that the span is over.
  if (safe.time <= until) return refuse("pending_verification");

  const findBlock = (time: bigint, known: bigint) =>
    findFirstBlock(
      async (blockNumber) => (await client.getBlock({ blockNumber })).timestamp >= time,
      { known, floor: -1n },
    );
  const next = await findBlock(until + 1n, safe.blockNumber);
  const first = await findBlock(from, next);
  const last = next - 1n;
  if (first > last) return refuse("chain_unavailable");
  let result: SpendingReview = "clear";
  let change = 0n;

  for (let fromBlock = first; fromBlock <= last; fromBlock += MAX_BLOCKS) {
    const end = fromBlock + MAX_BLOCKS - 1n;
    const range = { fromBlock, toBlock: end < last ? end : last };
    const transfers = { ...range, address: usdc, event: transferEvent, strict: true } as const;
    const [sent, received] = await Promise.all([
      client.getLogs({ ...transfers, args: { from: address } }),
      client.getLogs({ ...transfers, args: { to: address } }),
    ]);
    for (const { args } of received) change += args.value;
    for (const { args } of sent) change -= args.value;

    const payments = sent.filter(({ args }) => args.value > 0n);
    if (payments.length === 0) continue;
    const bought = await Promise.all(
      markets.map(({ market, abi }) =>
        client.getContractEvents({
          ...range,
          address: market,
          abi: youKnowMarketAbis[abi],
          eventName: "ForecastBought",
          args: { buyer: address },
          strict: true,
        }),
      ),
    );
    const describe = (transactionHash: Hex, market: Hex, value: bigint) =>
      `${transactionHash}/${market}/${value}`.toLowerCase();
    const purchases = bought
      .flat()
      .map((log) => describe(log.transactionHash, log.address, log.args.price));
    for (const { transactionHash, args } of payments) {
      // Each purchase explains one payment: two payments in one transaction need two.
      const index = purchases.indexOf(describe(transactionHash, args.to, args.value));
      if (index === -1) result = "unexplained";
      else purchases.splice(index, 1);
    }
  }

  // An event that the node has left out would look like "clear". The balance shows it.
  const balance = { address: usdc, abi: erc20Abi, functionName: "balanceOf" } as const;
  const [before, after] = await Promise.all([
    client.readContract({ ...balance, args: [address], blockNumber: first - 1n }),
    client.readContract({ ...balance, args: [address], blockNumber: last }),
  ]);
  if (after - before !== change) return refuse("chain_unavailable");
  return ok(result);
}
