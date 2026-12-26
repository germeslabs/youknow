import { type Evidence, evidenceSchema, forbiddenOperations, type Policy } from "./evidence";
import { marketOfPattern } from "./opening-rule";
import { mayReject, readAllowance } from "./payment-rule";

type Hex = `0x${string}`;

/** What this version of the wallet supports. In lowercase. Never taken from a policy, the market or the model. */
export type Pinned = {
  chainId: number;
  usdc: Hex;
  /** Markets that may be paid now. */
  payments: readonly Hex[];
  /** Markets whose forecasts can be opened: also the ones that take no new payments. */
  openings: readonly Hex[];
  /** A rule of Coinbase may not allow more for one payment, in USDC base units. */
  maxValue: bigint;
};

/** Safe to show and to log: a fixed list, without any text of Coinbase. */
export type UnverifiedReason =
  | "unknown_format"
  | "wrong_address"
  | "attachment_unknown"
  | "attachment_mismatch"
  | "not_active"
  | "no_rules_for_operation"
  | "forbidden_operation_accepted"
  | "payments_too_broad"
  | "openings_too_broad";

export type Judgement =
  | {
      verdict: "verified";
      policies: readonly Policy[];
      payments: { markets: readonly Hex[]; maxValue: bigint };
      openings: { markets: readonly Hex[] };
    }
  | { verdict: "unverified"; reason: UnverifiedReason }
  /** The rules are understood, and they allow this buyer nothing that we support. */
  | { verdict: "denied" };

const unverified = (reason: UnverifiedReason): Judgement => ({ verdict: "unverified", reason });

/**
 * Pure. Coinbase looks at the project first and at the account only when no rule of the project matches. So an accept of
 * either policy can take effect, and an account cannot take back what the project accepts. An operation without any
 * rule is ACCEPTED. One with a rule is refused unless an accept matches.
 */
export function judgePolicies(answer: unknown, address: Hex, pinned: Pinned): Judgement {
  const parsed = evidenceSchema.safeParse(answer);
  if (!parsed.success) return unverified("unknown_format");
  const buyer = address.toLowerCase() as Hex;
  if (parsed.data.account.address !== buyer) return unverified("wrong_address");

  const problem = findAttachmentProblem(parsed.data);
  if (problem) return unverified(problem);
  const policies = parsed.data.attached;
  if (policies.some(({ status }) => status !== "active")) return unverified("not_active");

  const rules = policies.flatMap((policy) => policy.rules);
  for (const operation of [...forbiddenOperations, "signEvmTypedData", "signEvmMessage"])
    if (!rules.some((rule) => rule.operation === operation))
      return unverified("no_rules_for_operation");
  if (rules.some(({ action, operation }) => action === "accept" && isForbidden(operation)))
    return unverified("forbidden_operation_accepted");

  const payments = judgePayments(rules, buyer, pinned);
  if (!payments) return unverified("payments_too_broad");
  const openings = judgeOpenings(rules, buyer, pinned);
  if (!openings) return unverified("openings_too_broad");
  if (!payments.markets.length && !openings.markets.length) return { verdict: "denied" };
  return { verdict: "verified", policies, payments, openings };
}

/** Coinbase allows one policy for the project and one for the account. Two ways of reading them have to agree. */
function findAttachmentProblem({
  account,
  project,
  attached,
}: Evidence): UnverifiedReason | undefined {
  const { policies: ids } = account;
  if (!ids) return "attachment_unknown";
  const ofProject = attached.filter(({ scope }) => scope === "project");
  const isComplete =
    ids.length === attached.length &&
    new Set(ids).size === ids.length &&
    ids.every((id) => attached.some((policy) => policy.id === id)) &&
    ofProject.length <= 1 &&
    attached.length - ofProject.length <= 1 &&
    project.length === ofProject.length;
  if (!isComplete) return "attachment_mismatch";
  // Also differs when somebody changed the policy between the two reads.
  return toText(project) === toText(ofProject) ? undefined : "attachment_mismatch";
}

function judgePayments(
  rules: Policy["rules"],
  buyer: Hex,
  { usdc, payments, openings, maxValue: ceiling }: Pinned,
): { markets: Hex[]; maxValue: bigint } | undefined {
  const typedData = rules.filter((rule) => rule.operation === "signEvmTypedData");
  const known: readonly string[] = [...payments, ...openings];
  const limits = new Map<string, bigint>();
  for (const rule of typedData.filter(({ action }) => action === "accept")) {
    const allowance = readAllowance(rule, { usdc, buyer });
    if (!allowance || allowance.maxValue > ceiling) return undefined;
    for (const market of allowance.markets) {
      // An old market is still ours: openings go on, and `payments` below leaves it out.
      if (!known.includes(market)) return undefined;
      limits.set(market, larger(limits.get(market) ?? 0n, allowance.maxValue));
    }
  }
  const rejects = typedData.filter(({ action }) => action === "reject");
  const allowed = payments.flatMap((market) => {
    const maxValue = limits.get(market) ?? 0n;
    const isPayable =
      maxValue > 0n && !rejects.some((rule) => mayReject(rule, { usdc, buyer, market, maxValue }));
    return isPayable ? [{ market, maxValue }] : [];
  });
  return {
    markets: allowed.map(({ market }) => market),
    // The scope has one limit for all markets, so it is the lowest one.
    maxValue:
      allowed.reduce<bigint | undefined>(
        (lowest, { maxValue }) => (lowest === undefined || maxValue < lowest ? maxValue : lowest),
        undefined,
      ) ?? 0n,
  };
}

function judgeOpenings(
  rules: Policy["rules"],
  buyer: Hex,
  { chainId, openings }: Pinned,
): { markets: Hex[] } | undefined {
  const messages = rules.filter((rule) => rule.operation === "signEvmMessage");
  const allowed = new Set<Hex>();
  for (const { criteria } of messages.filter(({ action }) => action === "accept")) {
    const [criterion, ...others] = criteria;
    if (!criterion || others.length) return undefined;
    const market = marketOfPattern(criterion.match, { chainId, markets: openings, buyer });
    if (!market) return undefined;
    allowed.add(market);
  }
  // Which texts a rejecting expression matches cannot be decided in general, so any of them stops the openings.
  const isRejected = messages.some(({ action }) => action === "reject");
  return { markets: isRejected ? [] : openings.filter((market) => allowed.has(market)) };
}

const isForbidden = (operation: string) =>
  (forbiddenOperations as readonly string[]).includes(operation);
const larger = (one: bigint, other: bigint) => (one > other ? one : other);

/** The same text for the same content, whatever the order of the keys is. */
export function toText(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === "bigint") return `${item}n`;
    if (typeof item !== "object" || item === null || Array.isArray(item)) return item;
    return Object.fromEntries(
      Object.entries(item).toSorted(([one], [other]) => (one < other ? -1 : 1)),
    );
  });
}
