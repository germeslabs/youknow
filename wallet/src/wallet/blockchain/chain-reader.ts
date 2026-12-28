import {
  type Deployment,
  deployments,
  EntryStatus,
  findDeployment,
  RoundStatus,
  youKnowMarketAbis,
} from "@youknow/shared";
import {
  createPublicClient,
  erc20Abi,
  http,
  parseAbi,
  type PublicClient,
  type Transport,
} from "viem";
import { baseSepolia } from "viem/chains";
import { ok, type Reference, refuse, type Result } from "#/contracts/public";
import type {
  ChainHead,
  ChainReader,
  Clock,
  PurchaseQuestion,
  PurchaseSnapshot,
} from "#/contracts/service";
import { type Hex, toLower } from "#/security/hex";
import { readPaymentEvidence } from "./payment-evidence";
import { readSpendingReview, type Span, type SpendingReview } from "./spending-review";

const REQUEST_TIMEOUT_MS = 5_000;
/** How far the time of the latest block may be from this computer's. Base makes several blocks a second. */
const MAX_BLOCK_DISTANCE_SECONDS = 30n;

const authorizationAbi = parseAbi([
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
]);

const createChainClient = (url: string) =>
  createPublicClient({
    chain: baseSepolia,
    // Without this viem would answer some reads from its own memory.
    cacheTime: 0,
    transport: http(url, {
      timeout: REQUEST_TIMEOUT_MS,
      // Pauses of 0.15, 0.3 and 0.6 seconds: enough to get below the limit of the node again.
      retryCount: 3,
      fetchOptions: { redirect: "error" },
    }),
  });
export type WalletChainReader = ChainReader & {
  /**
   * For an address whose earlier use nobody knows, see `spending-review.ts`. `pending_verification` until a safe block
   * covers the span.
   */
  reviewSpending: (address: Hex, span: Span) => Promise<Result<SpendingReview>>;
};
type ChainClient = PublicClient<Transport, typeof baseSepolia>;

/**
 * `rpcUrl` comes only from the trusted settings of the service, never from a request: whoever chooses the node decides
 * what the checks see. Without a usable address every read is refused, so nothing can be signed.
 */
export function openChainReader({
  rpcUrl,
  clock,
}: {
  rpcUrl: string | undefined;
  clock: Clock;
}): WalletChainReader {
  if (rpcUrl !== undefined && URL.parse(rpcUrl)?.protocol === "https:")
    return createChainReader({ client: createChainClient(rpcUrl), clock });
  const refuseRead = async () => refuse("chain_unavailable");
  return {
    head: refuseRead,
    purchaseSnapshot: refuseRead,
    paymentEvidence: refuseRead,
    hasCode: refuseRead,
    usdcBalance: refuseRead,
    isNonceUsed: refuseRead,
    reviewSpending: refuseRead,
  };
}

/** Our own reading of Base Sepolia. The market takes no part in it. */
export function createChainReader({
  client,
  clock,
}: {
  client: ChainClient;
  clock: Clock;
}): WalletChainReader {
  const isRecent = (blockTime: bigint) => {
    const distance = clock.now() - blockTime;
    return distance <= MAX_BLOCK_DISTANCE_SECONDS && distance >= -MAX_BLOCK_DISTANCE_SECONDS;
  };

  /**
   * Every value is read at one block. A node can be behind, on another chain, or drop the block in a reorganization
   * while we read, so the block is checked before and after. The texts of errors hold the request and stay here.
   * `mayGetOld` is for facts that stay true, so a slow node may take longer than the age limit to find them.
   */
  async function readAt<Value>(
    tag: "latest" | "safe",
    read: (head: ChainHead) => Promise<Result<Value>>,
    { mayGetOld }: { mayGetOld: boolean },
  ): Promise<Result<Value>> {
    try {
      const [chainId, latest] = await Promise.all([client.getChainId(), client.getBlock()]);
      if (chainId !== baseSepolia.id) return refuse("chain_unavailable");
      if (!isRecent(latest.timestamp)) return refuse("chain_unavailable");
      const block = tag === "safe" ? await client.getBlock({ blockTag: "safe" }) : latest;
      const { number: blockNumber, hash: blockHash, timestamp: time } = block;
      const result = await read({ chainId, blockNumber, blockHash, time });
      const after = await client.getBlock({ blockNumber });
      if (after.hash !== blockHash) return refuse("chain_unavailable");
      return mayGetOld || isRecent(time) ? result : refuse("chain_unavailable");
    } catch {
      return refuse("chain_unavailable");
    }
  }
  const atHead = <Value>(read: (head: ChainHead) => Promise<Result<Value>>) =>
    readAt("latest", read, { mayGetOld: false });

  const readCode = async (address: Hex, { blockNumber }: ChainHead) =>
    ((await client.getCode({ address, blockNumber })) ?? "0x") !== "0x";

  const readBalance = (usdc: Hex, address: Hex, { blockNumber }: ChainHead) =>
    client.readContract({
      address: usdc,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [address],
      blockNumber,
    });

  const readNonce = (usdc: Hex, owner: Hex, nonce: Hex, { blockNumber }: ChainHead) =>
    client.readContract({
      address: usdc,
      abi: authorizationAbi,
      functionName: "authorizationState",
      args: [owner, nonce],
      blockNumber,
    });

  async function readPurchase(
    deployment: Deployment,
    { entry: wanted, buyer, nonce }: PurchaseQuestion,
    head: ChainHead,
  ): Promise<Result<PurchaseSnapshot>> {
    const contract = {
      address: deployment.market,
      abi: youKnowMarketAbis[deployment.abi],
    } as const;
    const entry = await client.readContract({
      ...contract,
      functionName: "getEntry",
      args: [wanted.id],
      blockNumber: head.blockNumber,
    });
    if (entry.status === EntryStatus.None) return refuse("not_found");

    // One request for five answers: the public node takes only 25 requests a second from one address.
    const [[round, maxCopies, purchase, usdc, buyerBalance], buyerHasCode, isNonceUsed] =
      await Promise.all([
        client.multicall({
          allowFailure: false,
          blockNumber: head.blockNumber,
          contracts: [
            { ...contract, functionName: "getRound", args: [entry.roundId] },
            { ...contract, functionName: "maxCopies", args: [wanted.id] },
            { ...contract, functionName: "purchaseOf", args: [wanted.id, buyer] },
            { ...contract, functionName: "usdc" },
            {
              address: deployment.usdc,
              abi: erc20Abi,
              functionName: "balanceOf",
              args: [buyer],
            },
          ],
        }),
        readCode(buyer, head),
        nonce === undefined ? undefined : readNonce(deployment.usdc, buyer, nonce, head),
      ]);
    if (round.status === RoundStatus.None) return refuse("chain_unavailable");
    return ok({
      head,
      market: deployment.market,
      usdc: toLower(usdc),
      round: {
        roundId: entry.roundId,
        start: round.start,
        end: round.end,
        assets: round.assets,
        isVoided: round.status === RoundStatus.Voided,
      },
      entry: {
        entryId: wanted.id,
        roundId: entry.roundId,
        seller: toLower(entry.seller),
        commitHash: toLower(entry.commitHash),
        price: entry.price,
        copiesLeft: maxCopies - entry.sold,
      },
      buyer: toLower(buyer),
      nonce: nonce && toLower(nonce),
      hasBought: purchase !== 0,
      buyerBalance,
      buyerHasCode,
      isNonceUsed,
    });
  }

  const { current } = deployments;
  /** Balances and nonces belong to USDC, which is the same for every market of the chain. */
  const withUsdc = <Value>(read: (usdc: Hex, head: ChainHead) => Promise<Value>) =>
    atHead(async (head) =>
      current ? ok(await read(current.usdc, head)) : refuse("chain_unavailable"),
    );

  const findPinned = ({ chainId, market }: Reference) =>
    chainId === baseSepolia.id ? findDeployment(deployments, chainId, market) : undefined;

  return {
    head: () => atHead(async (head) => ok(head)),
    purchaseSnapshot: async (question) => {
      const deployment = findPinned(question.entry);
      if (!deployment) return refuse("not_found");
      return atHead((head) => readPurchase(deployment, question, head));
    },
    paymentEvidence: async (question, at) => {
      const deployment = findPinned(question.entry);
      if (!deployment) return refuse("not_found");
      // Only a payment that is confirmed counts at `latest`, and that does not go back.
      return readAt(
        at,
        async (head) =>
          ok(await readPaymentEvidence(client, deployment, question, head, at === "safe")),
        { mayGetOld: true },
      );
    },
    hasCode: (address) => atHead(async (head) => ok(await readCode(address, head))),
    usdcBalance: (address) => withUsdc((usdc, head) => readBalance(usdc, address, head)),
    isNonceUsed: (owner, nonce) => withUsdc((usdc, head) => readNonce(usdc, owner, nonce, head)),
    reviewSpending: (address, span) =>
      readAt(
        "safe",
        async (head) =>
          current
            ? readSpendingReview(
                client,
                { usdc: current.usdc, markets: deployments.all },
                address,
                span,
                head,
              )
            : refuse("chain_unavailable"),
        { mayGetOld: true },
      ),
  };
}
