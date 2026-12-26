import { createPublicClient, custom, http } from "viem";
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

/** The same node, but every request is cancelled when the signal aborts. For work with one deadline over many reads. */
export function withSignal(client: Pick<ChainClient, "request">, signal: AbortSignal) {
  return createPublicClient({
    chain: baseSepolia,
    cacheTime: 0,
    transport: custom(
      { request: (body) => client.request(body, { signal, retryCount: 0 }) },
      { retryCount: 0 },
    ),
  });
}
