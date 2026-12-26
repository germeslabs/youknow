import { closeSync, openSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { addressSchema, ok, refuse, type Result } from "#/contracts/public";
import type { Clock } from "#/contracts/service";

type Hex = `0x${string}`;

/** What the owner has decided. It is not a permission: a `connected` wallet is checked again after every start. */
export const savedStates = ["unconfigured", "connected", "disabled", "delete_pending"] as const;

export type SavedProfile = {
  installationId: string;
  profileId: string;
  /** Of the last credentials that this installation knew. 0 before the first import. */
  generation: number;
  state: (typeof savedStates)[number];
  address: Hex | undefined;
  /** Block time of an import. Payments wait until every signature that could exist then has ended. */
  heldSince: bigint | undefined;
};

type Key = Pick<SavedProfile, "installationId" | "profileId">;

/** Both calls end before they return, so nothing can come between a decision and its record. */
export type ProfileStore = {
  /** Undefined when nothing was saved. */
  load: (key: Key) => Result<SavedProfile | undefined>;
  /** `ok` means that it is on the disk. */
  save: (profile: SavedProfile) => Result<void>;
  close: () => void;
};

/** Public data only. There is no column for a credential, a name of an account or a policy. */
const schema = `
CREATE TABLE IF NOT EXISTS profiles (
  installation_id TEXT NOT NULL,
  profile_id      TEXT NOT NULL,
  generation      INTEGER NOT NULL,
  state           TEXT NOT NULL CHECK (state IN ('unconfigured', 'connected', 'disabled', 'delete_pending')),
  address         TEXT,
  held_since      INTEGER,
  updated_at      INTEGER NOT NULL,
  PRIMARY KEY (installation_id, profile_id)
) STRICT`;
/** "YKWP". Tells our file from a database of another program. */
const applicationId = 0x59_4b_57_50;
const version = 1;

const rowSchema = z.object({
  generation: z.bigint().nonnegative(),
  state: z.enum(savedStates),
  address: addressSchema.nullable(),
  held_since: z.bigint().nonnegative().nullable(),
});

/**
 * A file of its own next to the journal, in a folder that belongs to the user alone. Losing it is safe: without a record
 * a wallet counts as not connected, and the owner has to confirm the address again.
 */
export function openProfileStore({
  path,
  clock,
  lockTimeoutMs = 5000,
}: {
  path: string;
  clock: Clock;
  /** How long to wait for a service that is just stopping. */
  lockTimeoutMs?: number;
}): Result<ProfileStore> {
  let db: DatabaseSync | undefined;
  try {
    // Creates the file for this user alone and leaves an existing one as it is.
    closeSync(openSync(path, "a", 0o600));
    db = new DatabaseSync(path, { timeout: lockTimeoutMs, readBigInts: true });
    // The same as in the journal: a commit survives a power failure.
    db.exec("PRAGMA synchronous = EXTRA; PRAGMA fullfsync = ON");
    prepare(db);
    return ok(createStore(db, clock));
  } catch {
    // The text of the error may hold a path of the user.
    if (db?.isOpen) db.close();
    return refuse("storage_unavailable");
  }
}

function prepare(db: DatabaseSync) {
  const read = (name: string) => Number(db.prepare(`PRAGMA ${name}`).get()?.[name]);
  // Only one service has the file until it closes it. The mode comes after BEGIN: set before, a failed attempt would keep
  // its shared lock, and two services that start together would block each other.
  db.exec("BEGIN EXCLUSIVE; PRAGMA locking_mode = EXCLUSIVE");
  const found = { application: read("application_id"), version: read("user_version") };
  const isNew = found.application === 0 && found.version === 0;
  const isOurs = found.application === applicationId && found.version === version;
  if (!isNew && !isOurs) throw new Error("a file of another program or version");
  db.exec(schema);
  db.exec(`PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${version}; COMMIT`);
}

function createStore(db: DatabaseSync, clock: Clock): ProfileStore {
  const attempt = <Value>(work: () => Value): Result<Value> => {
    try {
      return ok(work());
    } catch {
      return refuse("storage_unavailable");
    }
  };
  return {
    load: ({ installationId, profileId }) =>
      attempt(() => {
        const row = db
          .prepare("SELECT * FROM profiles WHERE installation_id = ? AND profile_id = ?")
          .get(installationId, profileId);
        if (!row) return undefined;
        const { generation, state, address, held_since: heldSince } = rowSchema.parse(row);
        return {
          installationId,
          profileId,
          generation: Number(generation),
          state,
          address: (address as Hex | null) ?? undefined,
          heldSince: heldSince ?? undefined,
        };
      }),
    save: ({ installationId, profileId, generation, state, address, heldSince }) =>
      attempt(() => {
        db.prepare(
          `INSERT OR REPLACE INTO profiles
             (installation_id, profile_id, generation, state, address, held_since, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          installationId,
          profileId,
          generation,
          state,
          address?.toLowerCase() ?? null,
          heldSince ?? null,
          clock.now(),
        );
      }),
    close: () => {
      if (db.isOpen) db.close();
    },
  };
}
