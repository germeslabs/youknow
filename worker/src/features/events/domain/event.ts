export type MarketEvent = {
  blockNumber: number;
  /** Seconds since 1970, as in the contract. */
  blockTime: number;
  txHash: string;
  logIndex: number;
  name: string;
  roundId: string | null;
  entryId: string | null;
  /** The seller, buyer or authorizer. */
  account: string | null;
  data: Record<string, EventValue>;
};

export type EventValue = string | EventValue[];

/** Turns the arguments of an event into the columns and the JSON of the table `events`. */
export function describeArguments(
  args: Record<string, unknown>,
): Pick<MarketEvent, "roundId" | "entryId" | "account" | "data"> {
  const data = Object.fromEntries(
    Object.entries(args).map(([name, value]) => [name, toEventValue(value)]),
  );
  const text = (name: string) => (typeof data[name] === "string" ? data[name] : null);
  return {
    roundId: text("roundId"),
    entryId: text("entryId"),
    account: text("seller") ?? text("buyer") ?? text("authorizer"),
    data,
  };
}

/** Integers become decimal strings, because JavaScript loses precision above 2^53. Addresses and hashes are lowercase. */
function toEventValue(value: unknown): EventValue {
  if (typeof value === "bigint" || typeof value === "number") return value.toString();
  if (typeof value === "string") return value.toLowerCase();
  if (Array.isArray(value)) return value.map(toEventValue);
  throw new Error(`An event argument has an unexpected type: ${typeof value}`);
}
