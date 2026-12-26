import { openForecastMessage } from "@youknow/shared";

type Hex = `0x${string}`;

const ANY_ADDRESS = "0x[0-9a-f]{40}";
const NUMBER = "[1-9][0-9]*";

/**
 * The pattern of a rule that allows exactly the six lines of an opening for one market. It comes from the text of the
 * market itself, so a change of that text changes the pattern too.
 */
export function openingPattern({
  chainId,
  market,
  buyer,
}: {
  chainId: number;
  market: Hex;
  /** Without it the rule fits every buyer of the project. The signature still belongs to one of them. */
  buyer?: Hex;
}): string {
  const example = openForecastMessage({
    chainId,
    market,
    entryId: 1n,
    buyer: buyer ?? `0x${"0".repeat(40)}`,
    expiresAt: 1,
  });
  const lines = example.split("\n").map((line) => {
    if (line.startsWith("entryId: ")) return `entryId: ${NUMBER}`;
    if (line.startsWith("expiresAt: ")) return `expiresAt: ${NUMBER}`;
    if (line.startsWith("buyer: ") && !buyer) return `buyer: ${ANY_ADDRESS}`;
    return line;
  });
  return `^${lines.join("\n")}$`;
}

/**
 * The pinned market that a pattern opens for this buyer. Whether another expression is as narrow cannot be decided in
 * general, so only the text of `openingPattern` counts. A line break may be written as `\n` too.
 */
export function marketOfPattern(
  match: string,
  { chainId, markets, buyer }: { chainId: number; markets: readonly Hex[]; buyer: Hex },
): Hex | undefined {
  const pattern = match.replaceAll("\\n", "\n");
  return markets.find(
    (market) =>
      pattern === openingPattern({ chainId, market, buyer }) ||
      pattern === openingPattern({ chainId, market }),
  );
}
