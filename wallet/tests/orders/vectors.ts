import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseReference } from "#/contracts/public";
import type { OrderQuestion } from "#/contracts/service";
import type { Listing, ListedQuestion } from "#/security/order-validator";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Change = { name: string; set: Record<string, Json> };

/** The file is plain JSON, so that the tests of the market can read it too. */
type Vectors = {
  base: Json;
  accepted: (Change & { submitBefore: string; validBefore: string; digest: string })[];
  refused: (Change & { code: string; field: string })[];
  recheck: (Change & { result: string })[];
};

export const vectors = JSON.parse(
  readFileSync(join(import.meta.dirname, "../vectors/orders.json"), "utf8"),
) as Vectors;

/** The base question with the values of one case. Throws on a path that leads nowhere: such a case would prove nothing. */
export function questionOf(
  { name, set }: Change = { name: "base", set: {} },
): ListedQuestion & { listing: Listing } {
  const question = structuredClone(vectors.base);
  for (const [path, value] of Object.entries(set)) {
    const keys = path.split(".");
    const last = keys.pop() ?? "";
    const parent = keys.reduce<Json | undefined>(
      (node, key) => (node as { [key: string]: Json } | undefined)?.[key],
      question,
    );
    if (typeof parent !== "object" || parent === null) throw new Error(`${name}: no ${path}`);
    (parent as { [key: string]: Json })[last] = value;
  }
  return revive(question as unknown as Text);
}

/** The types of the question with every `bigint` as the decimal string of the file. */
type Text = {
  request: { entry: string; maxPrice: string };
  profile: Omit<OrderQuestion["profile"], "maxPrice"> & { maxPrice: string };
  listing: Listing;
  quote: { orderId: string; expiresAt: string; price: string; entry: string; typedData: unknown };
  policy: Omit<OrderQuestion["policy"], "payments"> & {
    payments: { markets: `0x${string}`[]; maxValue: string };
  };
  chain: {
    head: { chainId: number; blockNumber: string; blockHash: `0x${string}`; time: string };
    market: `0x${string}`;
    usdc: `0x${string}`;
    round: {
      roundId: string;
      start: string;
      end: string;
      assets: `0x${string}`[];
      isVoided: boolean;
    };
    entry: {
      entryId: string;
      roundId: string;
      seller: `0x${string}`;
      commitHash: `0x${string}`;
      price: string;
      copiesLeft: string;
    };
    buyer: `0x${string}`;
    nonce: `0x${string}`;
    hasBought: boolean;
    buyerBalance: string;
    buyerHasCode: boolean;
    isNonceUsed: boolean | null;
  };
};

function revive({
  request,
  profile,
  listing,
  quote,
  policy,
  chain,
}: Text): ListedQuestion & { listing: Listing } {
  const { head, round, entry } = chain;
  return {
    request: { entry: parseReference(request.entry), maxPrice: BigInt(request.maxPrice) },
    profile: { ...profile, maxPrice: BigInt(profile.maxPrice) },
    listing,
    quote: { ...quote, expiresAt: BigInt(quote.expiresAt), price: BigInt(quote.price) },
    policy: {
      ...policy,
      payments: { ...policy.payments, maxValue: BigInt(policy.payments.maxValue) },
    },
    chain: {
      ...chain,
      head: { ...head, blockNumber: BigInt(head.blockNumber), time: BigInt(head.time) },
      round: {
        ...round,
        roundId: BigInt(round.roundId),
        start: BigInt(round.start),
        end: BigInt(round.end),
      },
      entry: {
        ...entry,
        entryId: BigInt(entry.entryId),
        roundId: BigInt(entry.roundId),
        price: BigInt(entry.price),
        copiesLeft: BigInt(entry.copiesLeft),
      },
      buyerBalance: BigInt(chain.buyerBalance),
      isNonceUsed: chain.isNonceUsed ?? undefined,
    },
  };
}
