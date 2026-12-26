import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { holdsReservation, purchaseStates } from "#/contracts/public";
import { type Journal, openJournal } from "#/wallet/storage";
import {
  advanceTo,
  buyer,
  deadlines,
  entry,
  expiredUnused,
  hash,
  now,
  open,
  otherBuyer,
  paid,
  payment,
  profile,
  reserve,
  start,
  steps,
  unwrap,
} from "./support";

let folder: string;
let path: string;
const opened: Journal[] = [];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "youknow-journal-"));
  path = join(folder, "journal.sqlite");
});
afterEach(() => {
  for (const journal of opened.splice(0)) journal.close();
  rmSync(folder, { recursive: true, force: true });
});

const service = (options?: Parameters<typeof open>[1]) => {
  const journal = open(path, options);
  opened.push(journal);
  return journal;
};
const stateOf = async (journal: Journal, id: string) =>
  unwrap(await journal.read(id, profile)).state;
const refused = (code: string) => ({ ok: false, error: { code } });

/** Changes the file while no service runs. */
function edit(sql: string) {
  const db = new DatabaseSync(path);
  db.exec(sql);
  db.close();
}

test("a purchase goes from the reservation to the chain", async () => {
  const journal = service();
  const id = await advanceTo(journal, "sent");
  expect(await journal.advance(id, "sent", "verified")).toEqual(refused("internal"));
  const { operation } = unwrap(await journal.settle(id, paid));
  expect(operation).toEqual({
    operationId: id,
    profile,
    entry,
    buyer,
    state: "verified",
    payment,
    txHash: hash("aa"),
    opensAt: start,
    reason: undefined,
  });
  expect((await reserve(journal)).isNew).toBe(false);
});

test("one reservation for a buyer and an entry", async () => {
  const journal = service();
  const [one, two] = await Promise.all([reserve(journal), reserve(journal)]);
  expect([one.isNew, two.isNew]).toEqual([true, false]);
  expect(two.operation.operationId).toBe(one.operation.operationId);

  const sameInCapitals = {
    profile,
    entry: { ...entry, market: `0x${entry.market.slice(2).toUpperCase()}` as const },
    buyer: `0x${"B1".repeat(20)}` as const,
  };
  expect(unwrap(await journal.reserve(sameInCapitals)).isNew).toBe(false);

  const other = await journal.reserve({
    profile: { ...profile, profileId: "other" },
    entry,
    buyer,
  });
  expect(other).toEqual(refused("operation_in_progress"));

  expect(unwrap(await journal.reserve({ profile, entry, buyer: otherBuyer })).isNew).toBe(true);
  expect(unwrap(await journal.reserve({ profile, entry: { ...entry, id: 8n }, buyer })).isNew).toBe(
    true,
  );
});

test("only the owner reads an operation", async () => {
  const journal = service();
  const id = await advanceTo(journal, "submitted");
  for (const stranger of [
    { ...profile, profileId: "other" },
    { ...profile, installationId: "install-2" },
  ]) {
    expect(await journal.read(id, stranger)).toEqual(refused("not_found"));
  }
  expect(await journal.read(`op_${"00".repeat(16)}`, profile)).toEqual(refused("not_found"));
  expect(unwrap(await journal.read(id, { ...profile, generation: 2 })).operationId).toBe(id);
});

test("a nonce belongs to one live operation of a buyer", async () => {
  const journal = service();
  await advanceTo(journal, "submitted");
  const check = async (request: Partial<Parameters<Journal["reserve"]>[0]>) => {
    const { operation } = unwrap(await journal.reserve({ profile, entry, buyer, ...request }));
    return await journal.recordChecked(operation.operationId, payment);
  };
  expect(await check({ entry: { ...entry, id: 8n } })).toEqual(refused("order_mismatch"));
  // Another market of the same chain can use the same USDC.
  const otherMarket = { ...entry, market: `0x${"0e".repeat(20)}` as const };
  expect(await check({ entry: otherMarket })).toEqual(refused("order_mismatch"));
  expect((await check({ buyer: otherBuyer })).ok).toBe(true);
});

test("a stopped purchase frees the entry and the nonce", async () => {
  const journal = service();
  for (const to of ["cancelled", "refused"] as const) {
    const id = await advanceTo(journal, "awaiting_consent");
    unwrap(await journal.advance(id, "awaiting_consent", to));
  }
  await advanceTo(journal, "submitted");
});

test("no step is skipped, repeated or taken back", async () => {
  const journal = service();
  const { operationId: id } = (await reserve(journal)).operation;
  expect(await journal.advance(id, "reserved", "checked")).toEqual(refused("internal"));
  expect(await journal.advance(id, "reserved", "submitted")).toEqual(refused("internal"));
  unwrap(await journal.recordChecked(id, payment));
  expect(await journal.recordChecked(id, { ...payment, nonce: hash("12") })).toEqual(
    refused("internal"),
  );
  unwrap(await journal.advance(id, "checked", "awaiting_consent"));
  unwrap(await journal.advance(id, "awaiting_consent", "submitted"));
  expect(await journal.advance(id, "awaiting_consent", "submitted")).toEqual(refused("internal"));
  for (const to of ["cancelled", "refused", "not_charged", "conflict"] as const) {
    expect(await journal.advance(id, "submitted", to)).toEqual(refused("internal"));
  }
  expect(await stateOf(journal, id)).toBe("submitted");
});

test("the submission ends before the authorization", async () => {
  let time = now;
  const journal = service({ clock: { now: () => time } });
  const id = await advanceTo(journal, "awaiting_consent");
  time = now + 80n;
  expect(await journal.advance(id, "awaiting_consent", "submitted")).toEqual(
    refused("order_expired"),
  );
  time = deadlines.submitBefore;
  unwrap(await journal.advance(id, "awaiting_consent", "submitted"));

  // It can still be charged until second 95, so the entry stays taken, also when the clock of the computer is ahead.
  time = now + 1000n;
  const early = { ...expiredUnused.head, time: deadlines.validBefore - 1n };
  const { settlement } = unwrap(await journal.settle(id, { ...expiredUnused, head: early }));
  expect(settlement).toEqual({
    state: "pending_verification",
    reason: "authorization_still_valid",
  });
  expect((await reserve(journal)).isNew).toBe(false);
  unwrap(await journal.settle(id, expiredUnused));
  expect((await reserve(journal)).isNew).toBe(true);
});

test("a failure of the market does not free the entry", async () => {
  const journal = service();
  const id = await advanceTo(journal, "queued");
  unwrap(await journal.advance(id, "queued", "pending_verification"));
  expect((await reserve(journal)).isNew).toBe(false);
  expect(await journal.advance(id, "queued", "sent")).toEqual(refused("internal"));
});

test("a conflict keeps the transaction and the reservation", async () => {
  const journal = service();
  const id = await advanceTo(journal, "submitted");
  const { operation } = unwrap(await journal.settle(id, { ...paid, isAccounted: false }));
  expect([operation.state, operation.txHash]).toEqual(["conflict", hash("aa")]);
  expect((await reserve(journal)).isNew).toBe(false);
  expect(await journal.settle(id, expiredUnused)).toEqual(refused("internal"));
});

test("a transaction that only the market has claimed goes away with an unused payment", async () => {
  const journal = service();
  const id = await advanceTo(journal, "sent");
  expect(unwrap(await journal.settle(id, expiredUnused)).operation.txHash).toBeUndefined();
});

test("evidence about another payment is refused", async () => {
  const journal = service();
  const id = await advanceTo(journal, "submitted");
  for (const wrong of [
    { nonce: hash("12") },
    { buyer: otherBuyer },
    { entry: { ...entry, id: 8n } },
    { entry: { ...entry, market: otherBuyer } },
    { entry: { ...entry, chainId: 8453 } },
    { head: { ...expiredUnused.head, chainId: 8453 } },
  ]) {
    expect(await journal.settle(id, { ...expiredUnused, ...wrong })).toEqual(
      refused("order_mismatch"),
    );
  }
  expect(await stateOf(journal, id)).toBe("submitted");
  expect((await reserve(journal)).isNew).toBe(false);

  // The case of the letters is no difference.
  const same = {
    ...expiredUnused,
    buyer: `0x${"B1".repeat(20)}`,
    nonce: `0x${payment.nonce.slice(2).toUpperCase()}`,
  } as const;
  expect(unwrap(await journal.settle(id, same)).operation.state).toBe("not_charged");
});

test("nothing is settled before it was submitted", async () => {
  const journal = service();
  const id = await advanceTo(journal, "awaiting_consent");
  expect(await journal.settle(id, expiredUnused)).toEqual(refused("internal"));
});

test("a failed write does not count as submitted", async () => {
  let journal = service();
  const id = await advanceTo(journal, "awaiting_consent");
  journal.close();
  expect(await journal.advance(id, "awaiting_consent", "submitted")).toEqual(
    refused("storage_unavailable"),
  );
  expect(await journal.reserve({ profile, entry, buyer })).toEqual(refused("storage_unavailable"));

  // A write that fails halfway, as on a full disk.
  edit(`CREATE TRIGGER full AFTER UPDATE ON operations WHEN new.state = 'submitted'
        BEGIN SELECT RAISE(FAIL, 'disk full'); END`);
  journal = service();
  unwrap(await journal.recover());
  const second = await advanceTo(journal, "awaiting_consent");
  expect(await journal.advance(second, "awaiting_consent", "submitted")).toEqual(
    refused("storage_unavailable"),
  );
  expect(await stateOf(journal, second)).toBe("awaiting_consent");
  unwrap(await journal.advance(second, "awaiting_consent", "cancelled"));
});

test("a second service cannot open the journal, and recovery leaves the first one alone", async () => {
  const journal = service();
  const id = await advanceTo(journal, "awaiting_consent");
  const second = openJournal({
    path,
    mayCreate: false,
    clock: { now: () => now },
    lockTimeoutMs: 20,
  });
  expect(second).toEqual(refused("storage_unavailable"));
  expect(unwrap(await journal.recover())).toEqual([]);
  expect(await stateOf(journal, id)).toBe("awaiting_consent");
});

test.each(steps)("after a restart from %s", async (step) => {
  const first = service();
  const id = await advanceTo(first, step);
  first.close();
  const journal = service({ mayCreate: false });
  expect(await journal.advance(id, step, "cancelled"), "the old signature is gone").toEqual(
    refused("internal"),
  );
  const isSent = steps.indexOf(step) >= steps.indexOf("submitted");
  const expected = isSent ? "pending_verification" : "cancelled";
  const recovered = unwrap(await journal.recover());
  expect(recovered.map(({ operationId, state }) => [operationId, state])).toEqual([[id, expected]]);
  expect(recovered[0]?.reason).toBe(isSent ? undefined : "cancelled");
  expect((await reserve(journal)).isNew).toBe(!isSent);
});

test("lists what may have been paid and is not verified, for every profile", async () => {
  const journal = service();
  const list = async () =>
    unwrap(await journal.listUnresolved()).map(({ operationId, state }) => [operationId, state]);
  const id = await advanceTo(journal, "awaiting_consent");
  expect(await list()).toEqual([]);
  unwrap(await journal.advance(id, "awaiting_consent", "submitted"));
  expect(await list()).toEqual([[id, "submitted"]]);
  unwrap(await journal.settle(id, { ...paid, isAccounted: false }));
  expect(await list()).toEqual([[id, "conflict"]]);

  const other = { ...profile, profileId: "other" };
  const second = unwrap(await journal.reserve({ profile: other, entry, buyer: otherBuyer }));
  const secondId = second.operation.operationId;
  unwrap(await journal.recordChecked(secondId, payment));
  unwrap(await journal.advance(secondId, "checked", "awaiting_consent"));
  unwrap(await journal.advance(secondId, "awaiting_consent", "submitted"));
  expect(new Map((await list()) as [string, string][])).toEqual(
    new Map([
      [id, "conflict"],
      [secondId, "submitted"],
    ]),
  );
  unwrap(await journal.settle(secondId, { ...paid, buyer: otherBuyer }));
  expect(await list()).toEqual([[id, "conflict"]]);
});

test("the reason of a refusal is kept", async () => {
  const journal = service();
  const id = await advanceTo(journal, "checked");
  unwrap(await journal.advance(id, "checked", "refused", { reason: "price_too_high" }));
  expect(unwrap(await journal.read(id, profile)).reason).toBe("price_too_high");
});

test("a missing or foreign journal is never replaced", () => {
  const clock = { now: () => now };
  const unavailable = refused("storage_unavailable");
  expect(openJournal({ path, mayCreate: false, clock })).toEqual(unavailable);
  writeFileSync(path, "");
  expect(openJournal({ path, mayCreate: false, clock })).toEqual(unavailable);
  edit("CREATE TABLE other (id)");
  expect(openJournal({ path, mayCreate: true, clock })).toEqual(unavailable);
  writeFileSync(path, "not a database, but long enough to be read as the header of one".repeat(10));
  expect(openJournal({ path, mayCreate: true, clock })).toEqual(unavailable);
});

test("a journal of a newer version is refused", () => {
  service().close();
  edit("PRAGMA user_version = 2");
  expect(openJournal({ path, mayCreate: false, clock: { now: () => now } })).toEqual(
    refused("storage_unavailable"),
  );
});

test("the schema has the states of the contract and no place for a secret", () => {
  service().close();
  const db = new DatabaseSync(path);
  const insert = db.prepare(
    `INSERT INTO operations VALUES (?, 'i', 'p', 1, 'r', 84532, 'm', 7, 'b', ?, 'o', 'n', '1', 's', 'c', 1, 1, NULL, NULL, NULL, 1, 1)`,
  );
  for (const state of purchaseStates) {
    db.exec("DELETE FROM operations");
    insert.run("one", state);
    if (holdsReservation(state)) expect(() => insert.run("two", state), state).toThrow(/UNIQUE/);
    else insert.run("two", state);
  }
  const columns = db.prepare("SELECT name FROM pragma_table_info('operations')").all();
  db.close();
  // A new column needs a look at this list: no signature, credential, forecast or raw request.
  expect(columns.map(({ name }) => name).join(" ")).toBe(
    "id installation_id profile_id generation run chain_id market entry_id buyer state order_id nonce value " +
      "seller commit_hash submit_before valid_before tx_hash opens_at reason created_at updated_at",
  );
});

test.skipIf(process.platform === "win32")("only the user can read the file", () => {
  service();
  expect(statSync(path).mode & 0o777).toBe(0o600);
});
