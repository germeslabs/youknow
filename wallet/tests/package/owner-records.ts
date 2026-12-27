import { join } from "node:path";
import { expect } from "vitest";
import type { Clock, OperationStore, ProfileKey } from "#/contracts/service";
import { formatReference, type Reference, type Result } from "#/contracts/public";
import { BASE_SEPOLIA } from "#/security/network";
import { PROFILE_ID } from "#/wallet/service/profile";
import { openJournal } from "#/wallet/storage";
import { openProfileStore } from "#/wallet/storage/profiles";

/**
 * What an owner has on the disk after a payment without an answer and a disconnect. The wallet's own storage code writes
 * it into the files of the installed app. The buyer, the entry and the payment are made up, and nothing is signed or sent.
 */

const clock: Clock = { now: () => BigInt(Math.floor(Date.now() / 1000)) };
const buyer = `0x${"b1".repeat(20)}` as const;
const entry: Reference = {
  chainId: BASE_SEPOLIA,
  market: "0xbc998949ca83db2b051a9fe3d9332c66830d9093",
  id: 9_000_000_000_000n,
};
/** For the tools. */
export const openEntry = formatReference(entry);
const keyOf = (installationId: string): ProfileKey => ({
  installationId,
  profileId: PROFILE_ID,
  generation: 1,
});

function unwrap<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
/** Not `mayCreate`: the app has made the file. */
const open = (folder: string) =>
  unwrap(openJournal({ path: join(folder, "journal.sqlite"), mayCreate: false, clock }));
const reserve = async (journal: OperationStore, installationId: string) =>
  unwrap(await journal.reserve({ profile: keyOf(installationId), entry, buyer }));

/** The app has to be closed. Returns the number of the payment. */
export async function leaveOpenPayment(folder: string, installationId: string): Promise<string> {
  const profiles = unwrap(openProfileStore({ path: join(folder, "profiles.sqlite"), clock }));
  unwrap(
    profiles.save({
      ...keyOf(installationId),
      state: "disabled",
      address: buyer,
      heldSince: undefined,
    }),
  );
  profiles.close();

  const journal = open(folder);
  try {
    const { operationId } = (await reserve(journal, installationId)).operation;
    // Until this time the chain cannot prove that the money did not move, and the real app asks the real chain.
    const day = 86_400n;
    unwrap(
      await journal.recordChecked(operationId, {
        orderId: "order-1",
        nonce: `0x${"11".repeat(32)}`,
        value: 1_000_000n,
        seller: `0x${"5e".repeat(20)}`,
        commitHash: `0x${"c0".repeat(32)}`,
        deadlines: { submitBefore: clock.now() + day, validBefore: clock.now() + day },
      }),
    );
    unwrap(await journal.advance(operationId, "checked", "awaiting_consent"));
    unwrap(await journal.advance(operationId, "awaiting_consent", "submitted"));
    return operationId;
  } finally {
    journal.close();
  }
}

/** Another purchase of the same forecast finds the open payment instead of starting a second one. `folder` is a copy. */
export async function expectNoSecondPayment(
  folder: string,
  installationId: string,
  operationId: string,
) {
  const journal = open(folder);
  try {
    expect(await reserve(journal, installationId)).toMatchObject({
      isNew: false,
      operation: { operationId, state: "pending_verification" },
    });
  } finally {
    journal.close();
  }
}
