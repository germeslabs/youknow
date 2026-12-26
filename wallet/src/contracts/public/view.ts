import { z } from "zod";
import { errorCodeSchema } from "./errors";
import { profileStateSchema } from "./states";
import {
  addressSchema,
  positiveUsdcSchema,
  referenceSchema,
  unixSecondsSchema,
  usdcSchema,
} from "./values";

/**
 * Everything that the wallet service tells the page of the window. The host checks it too, in `src-tauri/src/view.rs`, and
 * `desktop/fixtures/views.json` keeps both equal. A field that is not here makes the whole message invalid, so that a
 * mistake does not get on screen.
 */
const askerSchema = z.strictObject({
  /** Null when the system could not prove which program it is. */
  client: z.enum(["codex", "claude-code"]).nullable(),
});
export type Asker = z.infer<typeof askerSchema>;

const request = {
  requestId: z.string().regex(/^[0-9a-f]{32}$/),
  askedBy: askerSchema,
  entry: referenceSchema,
  deadline: unixSecondsSchema,
};
const pendingRequestSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("pay"),
    ...request,
    seller: addressSchema,
    price: positiveUsdcSchema,
  }),
  z.strictObject({ kind: z.literal("open"), ...request }),
]);
export type PendingRequest = z.infer<typeof pendingRequestSchema>;

const accountSchema = z.strictObject({
  address: addressSchema,
  /** Written by the owner at Coinbase, or by somebody else with access there. */
  name: z.string().max(100).nullable(),
});

/** A payment that can still be charged, or that a person has to look at. */
const unresolvedSchema = z.strictObject({
  entry: referenceSchema,
  state: z.enum(["submitted", "queued", "sent", "pending_verification", "conflict"]),
  price: positiveUsdcSchema,
});
export type Unresolved = z.infer<typeof unresolvedSchema>;

export const viewSchema = z.strictObject({
  /** Of the profile, 0 before there is one. A button sends back the one that it was drawn for. */
  generation: z.int().nonnegative(),
  state: profileStateSchema,
  chainId: z.literal(84_532),
  address: addressSchema.nullable(),
  /** The owner chooses one of them while the state is `choosing_address`. */
  accounts: z.array(accountSchema).max(200),
  /** Null when it could not be read, which is not zero. */
  balance: usdcSchema.nullable(),
  maxPrice: usdcSchema.nullable(),
  markets: z.array(addressSchema).max(20),
  checks: z.strictObject({ address: z.boolean(), policy: z.boolean(), signature: z.boolean() }),
  /** Why the last step did not work. */
  problem: errorCodeSchema.nullable(),
  /**
   * What the last deletion could not remove. A `client_entry` that the owner has changed has to be deleted by hand in the
   * settings of the agent client.
   */
  remaining: z.enum(["credentials", "client_entry"]).nullable(),
  /** The stored keys are of no use any more. The owner imports them again or deletes them. */
  areKeysDamaged: z.boolean(),
  /** Keys of another import could not be deleted. The wallet does not use them, and `reconnect` tries again. */
  hasOldKeys: z.boolean(),
  /** Shown before a disconnect or a deletion, which cancel none of them. Null when the journal cannot be read. */
  unresolved: z.array(unresolvedSchema).max(100).nullable(),
  setupAskedBy: askerSchema.nullable(),
  /** Set by the host, which alone holds it. The service leaves it out. */
  request: pendingRequestSchema.nullable(),
  isSimulated: z.boolean(),
});
export type View = z.infer<typeof viewSchema>;
