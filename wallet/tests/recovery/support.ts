import type {
  Clock,
  Operation,
  OperationStore,
  PaymentEvidence,
  ProfileKey,
} from "#/contracts/service";
import type { Reference, Result } from "#/contracts/public";
import { type Journal, type JournalOptions, openJournal } from "#/wallet/storage";

/** Made-up values only. Node runs this file without a build too, so it imports nothing of Vitest. */

export const market = "0xbc998949ca83db2b051a9fe3d9332c66830d9093";
export const buyer = `0x${"b1".repeat(20)}` as const;
export const otherBuyer = `0x${"b2".repeat(20)}` as const;
export const entry: Reference = { chainId: 84_532, market, id: 7n };
export const profile: ProfileKey = {
  installationId: "install-1",
  profileId: "buyer",
  generation: 1,
};

/** The example of W01: 100 seconds to the start, submission until 70, authorization until 95. */
export const now = 1_800_000_000n;
export const deadlines = { submitBefore: now + 70n, validBefore: now + 95n };
export const start = now + 100n;

export const hash = (byte: string) => `0x${byte.repeat(32)}` as const;
export const payment: NonNullable<Operation["payment"]> = {
  orderId: "order-1",
  nonce: hash("11"),
  value: 1_000_000n,
  seller: `0x${"5e".repeat(20)}`,
  commitHash: hash("c0"),
  deadlines,
};

const fixedClock: Clock = { now: () => now };

export function unwrap<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

export const open = (path: string, options: Partial<JournalOptions> = {}): Journal =>
  unwrap(openJournal({ path, mayCreate: true, clock: fixedClock, ...options }));

export const reserve = async (journal: OperationStore) =>
  unwrap(await journal.reserve({ profile, entry, buyer }));

/** The steps of a purchase in their order. Each one is on the disk when it returns. */
export const steps = [
  "reserved",
  "checked",
  "awaiting_consent",
  "submitted",
  "queued",
  "sent",
  "pending_verification",
] as const;
export type Step = (typeof steps)[number];

export async function advanceTo(journal: OperationStore, step: Step): Promise<string> {
  const { operationId } = (await reserve(journal)).operation;
  for (const [index, next] of steps.slice(0, steps.indexOf(step) + 1).entries()) {
    if (next === "checked") unwrap(await journal.recordChecked(operationId, payment));
    else if (index > 0) {
      const from = steps[index - 1] as Step;
      const facts = next === "sent" ? { txHash: hash("aa"), opensAt: start } : {};
      unwrap(await journal.advance(operationId, from, next, facts));
    }
  }
  return operationId;
}

/** A safe block at the end of the authorization, which was never used. */
export const expiredUnused: PaymentEvidence = {
  entry,
  buyer,
  nonce: payment.nonce,
  usdc: `0x${"05".repeat(20)}`,
  head: { chainId: 84_532, blockNumber: 1n, blockHash: hash("bb"), time: deadlines.validBefore },
  isSafe: true,
  authorization: { state: "unused" },
  recorded: { seller: payment.seller, commitHash: payment.commitHash },
  isAccounted: false,
  purchase: { state: "not_bought" },
  returnedIn: undefined,
};

export const paid: PaymentEvidence = {
  ...expiredUnused,
  head: { ...expiredUnused.head, time: now + 20n },
  authorization: { state: "transferred", txHash: hash("aa"), to: market, amount: payment.value },
  isAccounted: true,
  purchase: { state: "bought", txHash: hash("aa") },
};
