import { z } from "zod";
import {
  addressSchema,
  positiveUsdcSchema,
  profileStateSchema,
  referenceSchema,
  unixSecondsSchema,
  usdcSchema,
} from "#/contracts/public";

/**
 * Everything that the trusted service tells this page, the twin of `src-tauri/src/view.rs`. `fixtures/views.json` keeps
 * both equal. A field that is not here makes the whole message invalid, so that a mistake there does not get on screen.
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

export const viewSchema = z.strictObject({
  revision: z.int().nonnegative(),
  generation: z.int().nonnegative(),
  state: profileStateSchema,
  chainId: z.literal(84_532),
  address: addressSchema.nullable(),
  /** Null when it could not be read, which is not zero. */
  balance: usdcSchema.nullable(),
  maxPrice: usdcSchema.nullable(),
  markets: z.array(addressSchema).max(20),
  checks: z.strictObject({ address: z.boolean(), policy: z.boolean(), signature: z.boolean() }),
  setupAskedBy: askerSchema.nullable(),
  request: pendingRequestSchema.nullable(),
  isSimulated: z.boolean(),
});
export type View = z.infer<typeof viewSchema>;

/** An answer to the first question can arrive after a newer event. */
export const newerView = (shown: View | undefined, arrived: View): View =>
  shown && shown.revision > arrived.revision ? shown : arrived;

/** USDC has 6 decimals. At least two are shown, and nothing is rounded: this is money. */
export function formatUsdc(units: string): string {
  const digits = units.padStart(7, "0");
  const whole = digits.slice(0, -6).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${whole}.${digits.slice(-6).replace(/0{1,4}$/, "")}`;
}

/** Like 0x1234…abcd. The whole address is shown where the owner has to compare it. */
export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

const clientNames = { codex: "Codex", "claude-code": "Claude Code" } as const;
/** Says plainly when the program is not known, because the owner decides whom to trust. */
export const nameOf = ({ client }: Asker) =>
  client === null ? "An unverified program" : clientNames[client];
