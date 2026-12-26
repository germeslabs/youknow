import { randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { z } from "zod";
import {
  addressSchema,
  canMovePurchase,
  errorCodeSchema,
  formatReference,
  hash32Schema,
  mayHaveCharged,
  ok,
  operationIdSchema,
  purchaseStateSchema,
  type Reference,
  type Result,
  refuse,
} from "#/contracts/public";
import {
  type Clock,
  canSubmit,
  type Operation,
  type OperationStore,
  type PaymentEvidence,
  type ProfileKey,
  type Settlement,
} from "#/contracts/service";
import { migrate } from "./schema";
import { isSameHex, settlePayment } from "./settlement";

type Hex = `0x${string}`;

export type Journal = OperationStore & {
  /** Of all profiles: whatever may have been paid and is not `verified`, also a `conflict`. Oldest first. */
  listUnresolved: () => Promise<Result<readonly Operation[]>>;
  /** Lets go of the file, for a clean stop of the service. */
  close: () => void;
};

export type JournalOptions = {
  /** In a folder that belongs to the user alone. On Windows the folder decides who can read the file. */
  path: string;
  /**
   * Only while a wallet is set up for the first time. Later a missing journal is an error: a new empty one would hide a
   * payment that is still open.
   */
  mayCreate: boolean;
  clock: Clock;
  /** How long to wait for a service that is just stopping. The process stands still meanwhile. */
  lockTimeoutMs?: number;
};

/**
 * Opens the journal and keeps it for this process alone until `close` or the end of the process. A second service gets
 * `storage_unavailable`. Call `recover` before anything else.
 */
export function openJournal(options: JournalOptions): Result<Journal> {
  const { path, mayCreate, clock, lockTimeoutMs = 5000 } = options;
  let db: DatabaseSync | undefined;
  try {
    if (mayCreate) createPrivate(path);
    else if (!existsSync(path)) return refuse("storage_unavailable");
    db = new DatabaseSync(path, { timeout: lockTimeoutMs, readBigInts: true });
    // A commit must survive a power failure. EXTRA also syncs the folder, and macOS flushes the disk itself only with
    // fullfsync. The exclusive mode holds the lock between transactions, and the system drops it when the process ends.
    db.exec("PRAGMA synchronous = EXTRA; PRAGMA fullfsync = ON; PRAGMA locking_mode = EXCLUSIVE");
    if (migrate(db, mayCreate) === "ready") return ok(createJournal(db, clock));
  } catch {
    // The reason stays here: the text of an error may hold a path of the user.
  }
  if (db?.isOpen) db.close();
  return refuse("storage_unavailable");
}

function createPrivate(path: string) {
  try {
    closeSync(openSync(path, "wx", 0o600));
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
  }
}

const live = "state NOT IN ('refused', 'cancelled', 'not_charged')";

function createJournal(db: DatabaseSync, clock: Clock): Journal {
  const run = randomBytes(16).toString("hex");

  /** Everything in one transaction. A refusal changes nothing, and a failure of the storage is one too. */
  const change = async <Value>(work: () => Result<Value>): Promise<Result<Value>> => {
    try {
      db.exec("BEGIN IMMEDIATE");
      const result = work();
      db.exec(result.ok ? "COMMIT" : "ROLLBACK");
      return result;
    } catch {
      try {
        if (db.isTransaction) db.exec("ROLLBACK");
      } catch {
        // The next BEGIN fails as well, so the journal stays unavailable.
      }
      return refuse("storage_unavailable");
    }
  };

  const find = (operationId: string) => {
    const row = db.prepare("SELECT * FROM operations WHERE id = ?").get(operationId);
    return row && readRow(row);
  };

  const save = (operationId: string, values: Record<string, SQLInputValue>) => {
    const columns = Object.entries({ ...values, updated_at: clock.now() });
    db.prepare(
      `UPDATE operations SET ${columns.map(([name]) => `${name} = ?`).join(", ")} WHERE id = ?`,
    ).run(...columns.map(([, value]) => value), operationId);
    const saved = find(operationId);
    if (!saved) throw new Error("the operation is gone");
    return saved.operation;
  };

  return {
    reserve: ({ profile, entry, buyer }) =>
      change<{ operation: Operation; isNew: boolean }>(() => {
        const wanted = [entry.chainId, lower(entry.market), entry.id, lower(buyer)] as const;
        const row = db
          .prepare(
            `SELECT * FROM operations WHERE chain_id = ? AND market = ? AND entry_id = ? AND buyer = ? AND ${live}`,
          )
          .get(...wanted);
        if (row) {
          const { operation } = readRow(row);
          return isSameOwner(operation.profile, profile)
            ? ok({ operation, isNew: false })
            : refuse("operation_in_progress");
        }
        const operationId = `op_${randomBytes(16).toString("hex")}`;
        const now = clock.now();
        db.prepare(
          `INSERT INTO operations (id, installation_id, profile_id, generation, run, chain_id, market, entry_id, buyer,
             state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, ?)`,
        ).run(
          operationId,
          profile.installationId,
          profile.profileId,
          profile.generation,
          run,
          ...wanted,
          now,
          now,
        );
        const saved = find(operationId);
        if (!saved) throw new Error("the operation is gone");
        return ok({ operation: saved.operation, isNew: true });
      }),

    recordChecked: (operationId, payment) =>
      change(() => {
        const found = find(operationId);
        if (!found) return refuse("not_found");
        const { operation } = found;
        if (found.run !== run || operation.state !== "reserved") return refuse("internal");
        const { submitBefore, validBefore } = payment.deadlines;
        if (payment.value <= 0n || submitBefore > validBefore) return refuse("internal");
        const nonce = lower(payment.nonce);
        const taken = db
          .prepare(
            `SELECT 1 FROM operations WHERE chain_id = ? AND buyer = ? AND nonce = ? AND ${live}`,
          )
          .get(operation.entry.chainId, operation.buyer, nonce);
        if (taken) return refuse("order_mismatch");
        return ok(
          save(operationId, {
            state: "checked",
            order_id: payment.orderId,
            nonce,
            value: String(payment.value),
            seller: lower(payment.seller),
            commit_hash: lower(payment.commitHash),
            submit_before: submitBefore,
            valid_before: validBefore,
          }),
        );
      }),

    advance: (operationId, from, to, facts = {}) =>
      change(() => {
        const found = find(operationId);
        if (!found) return refuse("not_found");
        const { operation } = found;
        // After a restart the signature is gone, so only `settle` may go on with an old operation.
        if (found.run !== run || operation.state !== from) return refuse("internal");
        // `checked` needs the order, and only the chain proves an end after `submitted`.
        const needsMore =
          to === "checked" || to === "verified" || to === "not_charged" || to === "conflict";
        if (needsMore || !canMovePurchase(from, to)) return refuse("internal");
        if (to === "submitted") {
          if (!operation.payment) return refuse("internal");
          if (!canSubmit(clock.now(), operation.payment.deadlines)) return refuse("order_expired");
        }
        return ok(
          save(operationId, {
            state: to,
            ...(facts.txHash !== undefined && { tx_hash: lower(facts.txHash) }),
            ...(facts.opensAt !== undefined && { opens_at: facts.opensAt }),
            ...(facts.reason !== undefined && { reason: facts.reason }),
          }),
        );
      }),

    read: (operationId, profile) =>
      change(() => {
        const operation = find(operationId)?.operation;
        return operation && isSameOwner(operation.profile, profile)
          ? ok(operation)
          : refuse("not_found");
      }),

    recover: () =>
      change(() => {
        const rows = db
          .prepare(
            `SELECT * FROM operations WHERE run <> ? AND ${live} AND state NOT IN ('verified', 'conflict')
             ORDER BY created_at, id`,
          )
          .all(run);
        return ok(
          rows.map((row) => {
            const { operation } = readRow(row);
            if (operation.state === "pending_verification") return operation;
            return save(
              operation.operationId,
              mayHaveCharged(operation.state)
                ? { state: "pending_verification" }
                : { state: "cancelled", reason: "cancelled" },
            );
          }),
        );
      }),

    settle: (operationId, evidence) =>
      change<{ operation: Operation; settlement: Settlement }>(() => {
        const operation = find(operationId)?.operation;
        if (!operation) return refuse("not_found");
        const { payment, state } = operation;
        if (!payment || !mayHaveCharged(state) || state === "verified" || state === "conflict") {
          return refuse("internal");
        }
        if (!isAbout(evidence, operation, payment.nonce)) return refuse("internal");
        const settlement = settlePayment(payment, evidence);
        if (settlement.state === "pending_verification") return ok({ operation, settlement });
        // The hash that the market has claimed proves nothing, so the one from the chain replaces it, also with nothing.
        const txHash = settlement.txHash === undefined ? null : lower(settlement.txHash);
        const saved = save(operationId, { state: settlement.state, tx_hash: txHash });
        return ok({ operation: saved, settlement });
      }),

    listUnresolved: () =>
      change(() => {
        const rows = db.prepare(`SELECT * FROM operations WHERE ${live} ORDER BY created_at, id`);
        const operations = rows.all().map((row) => readRow(row).operation);
        return ok(operations.filter(({ state }) => mayHaveCharged(state) && state !== "verified"));
      }),

    close: () => {
      if (db.isOpen) db.close();
    },
  };
}

const lower = (hex: Hex) => hex.toLowerCase() as Hex;

/** A new generation is still the same owner, who must find the purchases made before a reconnect. */
const isSameOwner = (one: ProfileKey, other: ProfileKey) =>
  one.installationId === other.installationId && one.profileId === other.profileId;

const isAbout = (evidence: PaymentEvidence, { entry, buyer }: Operation, nonce: Hex) =>
  formatReference(evidence.entry) === formatReference(entry) &&
  evidence.head.chainId === entry.chainId &&
  isSameHex(evidence.buyer, buyer) &&
  isSameHex(evidence.nonce, nonce);

const hex = z.custom<Hex>((value) => typeof value === "string" && value.startsWith("0x"));
const address = addressSchema.pipe(hex);
const hash32 = hash32Schema.pipe(hex);
const time = z.bigint().nonnegative();
const rowSchema = z.object({
  id: operationIdSchema,
  installation_id: z.string(),
  profile_id: z.string(),
  generation: z.bigint(),
  run: z.string(),
  chain_id: z.bigint(),
  market: address,
  entry_id: z.bigint().positive(),
  buyer: address,
  state: purchaseStateSchema,
  order_id: z.string().nullable(),
  nonce: hash32.nullable(),
  value: z
    .string()
    .regex(/^[1-9]\d*$/)
    .nullable(),
  seller: address.nullable(),
  commit_hash: hash32.nullable(),
  submit_before: time.nullable(),
  valid_before: time.nullable(),
  tx_hash: hash32.nullable(),
  opens_at: time.nullable(),
  reason: errorCodeSchema.nullable(),
});

/** Throws on a row that this version would not write, and the caller gets `storage_unavailable`. */
function readRow(raw: unknown): { run: string; operation: Operation } {
  const row = rowSchema.parse(raw);
  const {
    order_id: orderId,
    nonce,
    value,
    seller,
    commit_hash: commitHash,
    submit_before: submitBefore,
    valid_before: validBefore,
  } = row;
  const hasPayment =
    orderId !== null &&
    nonce !== null &&
    value !== null &&
    seller !== null &&
    commitHash !== null &&
    submitBefore !== null &&
    validBefore !== null;
  const entry: Reference = { chainId: Number(row.chain_id), market: row.market, id: row.entry_id };
  return {
    run: row.run,
    operation: {
      operationId: row.id,
      profile: {
        installationId: row.installation_id,
        profileId: row.profile_id,
        generation: Number(row.generation),
      },
      entry,
      buyer: row.buyer,
      state: row.state,
      payment: hasPayment
        ? {
            orderId,
            nonce,
            value: BigInt(value),
            seller,
            commitHash,
            deadlines: { submitBefore, validBefore },
          }
        : undefined,
      txHash: row.tx_hash ?? undefined,
      opensAt: row.opens_at ?? undefined,
      reason: row.reason ?? undefined,
    },
  };
}
