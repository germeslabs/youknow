import { createPublicClient, http } from "viem";
import { baseSepolia } from "viem/chains";

const REQUEST_TIMEOUT_MS = 10_000;

/** Failed requests are not repeated here: the loops do that, with growing pauses and a line in the log. */
export function createChainClient(url: string) {
  return createPublicClient({
    chain: baseSepolia,
    // Without this viem would answer some reads from its own memory.
    cacheTime: 0,
    transport: http(url, { timeout: REQUEST_TIMEOUT_MS, retryCount: 0 }),
  });
}

export type ChainClient = ReturnType<typeof createChainClient>;
