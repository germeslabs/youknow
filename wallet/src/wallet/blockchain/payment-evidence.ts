import { type Deployment, EntryStatus, youKnowMarketAbis } from "@youknow/shared";
import { parseAbi, parseAbiItem, type PublicClient, type Transport } from "viem";
import type { baseSepolia } from "viem/chains";
import type { ChainHead, PaymentEvidence, PaymentQuestion } from "#/contracts/service";
import { isSameHex, toLower } from "#/security/hex";
import { findFirstBlock } from "./first-block";

type ChainClient = PublicClient<Transport, typeof baseSepolia>;

const authorizationAbi = parseAbi([
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
]);
const authorizationEvents = parseAbi([
  "event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)",
  "event AuthorizationCanceled(address indexed authorizer, bytes32 indexed nonce)",
]);
const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

/**
 * What became of one payment, as of the block `head`. Only reads, no conclusions: the journal decides.
 *
 * The node gives events of at most 200 blocks at once, and a computer can be off for days. So we do not look through
 * the events. We look for the block in which the state changed and ask only that block for its event. It works because
 * a used nonce, an accounted payment and a purchase never go back.
 */
export async function readPaymentEvidence(
  client: ChainClient,
  { market, usdc, abi: version, deployBlock }: Deployment,
  { entry, buyer, nonce }: PaymentQuestion,
  head: ChainHead,
  isSafe: boolean,
): Promise<PaymentEvidence> {
  const abi = youKnowMarketAbis[version];
  const calls = {
    isUsed: {
      address: usdc,
      abi: authorizationAbi,
      functionName: "authorizationState",
      args: [buyer, nonce],
    },
    isAccounted: { address: market, abi, functionName: "accounted", args: [buyer, nonce] },
    purchase: { address: market, abi, functionName: "purchaseOf", args: [entry.id, buyer] },
  } as const;
  const [isUsed, isAccounted, purchaseStatus, recorded] = await client.multicall({
    allowFailure: false,
    blockNumber: head.blockNumber,
    contracts: [
      calls.isUsed,
      calls.isAccounted,
      calls.purchase,
      { address: market, abi, functionName: "getEntry", args: [entry.id] },
    ],
  });

  /** The first block in which `holds` is true. It is true at the head. Most often all three change in the same block. */
  async function findChange(
    holds: (blockNumber: bigint) => Promise<boolean>,
    likely?: bigint,
  ): Promise<bigint> {
    const beforeMarket = BigInt(deployBlock) - 1n;
    if (likely === undefined)
      return findFirstBlock(holds, { known: head.blockNumber, floor: beforeMarket });
    if (!(await holds(likely)))
      return findFirstBlock(holds, { known: head.blockNumber, floor: likely });
    return (await holds(likely - 1n))
      ? findFirstBlock(holds, { known: likely - 1n, floor: beforeMarket })
      : likely;
  }

  async function readAuthorization(block: bigint): Promise<PaymentEvidence["authorization"]> {
    const range = { address: usdc, fromBlock: block, toBlock: block } as const;
    const found = await client.getLogs({ ...range, events: authorizationEvents, strict: true });
    const change = found.find(
      ({ args }) => isSameHex(args.authorizer, buyer) && isSameHex(args.nonce, nonce),
    );
    if (!change) return { state: "used_without_event" };
    const txHash = change.transactionHash;
    if (change.eventName === "AuthorizationCanceled") return { state: "cancelled", txHash };
    const transfers = await client.getLogs({
      ...range,
      event: transferEvent,
      args: { from: buyer },
      strict: true,
    });
    // USDC writes the transfer right after the use of its authorization. Another one of this buyer is another payment.
    const transfer = transfers.find(
      (log) => log.transactionHash === txHash && log.logIndex === change.logIndex + 1,
    );
    if (!transfer) return { state: "used_without_event" };
    const { to, value } = transfer.args;
    return { state: "transferred", txHash, to: toLower(to), amount: value };
  }

  async function readPurchase(block: bigint): Promise<PaymentEvidence["purchase"]> {
    const [log] = await client.getContractEvents({
      address: market,
      abi,
      eventName: "ForecastBought",
      args: { entryId: entry.id, buyer },
      fromBlock: block,
      toBlock: block,
    });
    return log
      ? { state: "bought", txHash: log.transactionHash }
      : { state: "bought_without_event" };
  }

  async function readReturn(block: bigint) {
    const [log] = await client.getContractEvents({
      address: market,
      abi,
      eventName: "InterceptedReturned",
      args: { authorizer: buyer, nonce },
      fromBlock: block,
      toBlock: block,
    });
    return log?.transactionHash;
  }

  const paidIn = isUsed
    ? await findChange((blockNumber) => client.readContract({ ...calls.isUsed, blockNumber }))
    : undefined;
  const authorization: PaymentEvidence["authorization"] =
    paidIn === undefined ? { state: "unused" } : await readAuthorization(paidIn);
  const purchase: PaymentEvidence["purchase"] =
    purchaseStatus === 0
      ? { state: "not_bought" }
      : await readPurchase(
          await findChange(
            async (blockNumber) =>
              (await client.readContract({ ...calls.purchase, blockNumber })) !== 0,
            paidIn,
          ),
        );
  const returnedIn = isAccounted
    ? await readReturn(
        await findChange(
          (blockNumber) => client.readContract({ ...calls.isAccounted, blockNumber }),
          paidIn,
        ),
      )
    : undefined;

  return {
    buyer: toLower(buyer),
    nonce: toLower(nonce),
    entry,
    usdc,
    head,
    isSafe,
    authorization,
    recorded:
      recorded.status === EntryStatus.None
        ? undefined
        : { seller: toLower(recorded.seller), commitHash: toLower(recorded.commitHash) },
    isAccounted,
    purchase,
    returnedIn,
  };
}
