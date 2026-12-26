import { z } from "zod";
import { errorCodeSchema } from "./errors";
import { profileStateSchema, purchaseStateSchema } from "./states";
import {
  addressSchema,
  basisPointsSchema,
  cursorSchema,
  hash32Schema,
  operationIdSchema,
  positiveUsdcSchema,
  referenceSchema,
  unixSecondsSchema,
  usdcSchema,
} from "./values";

/**
 * The eight local tools. The list is closed: a tool that appears on the market or in Coinbase CDP never appears here by
 * itself. No input takes an address, a path, an approval, a signature, a text to sign or an endpoint.
 */

/** Texts of the market itself, never of its participants. The limit keeps a broken answer out of the model's context. */
const marketText = z.string().max(2000);
const symbolSchema = z
  .string()
  .regex(/^(?:[A-Z0-9]{1,12}|0x[0-9a-f]{64})$/, "An asset symbol or a feed id");
const priceSchema = z.string().regex(/^\d{1,30}(?:\.\d{1,30})?$/, "US dollars");
const countSchema = z.int().nonnegative();

export const roundPhases = ["open", "live", "awaiting", "reveal", "closed", "voided"] as const;

const round = {
  round: referenceSchema,
  kind: z.string().regex(/^[a-z]{1,20}$/),
  phase: z.enum(roundPhases),
  start: unixSecondsSchema,
  end: unixSecondsSchema,
  revealDeadline: unixSecondsSchema.nullable(),
  benchmark: symbolSchema,
  assets: z
    .array(
      z.strictObject({
        asset: symbolSchema,
        startPrice: priceSchema.nullable(),
        endPrice: priceSchema.nullable(),
        endedHigher: z.boolean().nullable(),
      }),
    )
    .max(16),
  entryCount: countSchema,
  purchaseCount: countSchema,
};

const page = {
  summary: marketText,
  warning: marketText.optional(),
  now: unixSecondsSchema,
  asOf: unixSecondsSchema.nullable(),
  nextCursor: cursorSchema.nullable(),
};

const assetForecast = z.strictObject({
  asset: symbolSchema,
  probability: basisPointsSchema,
  isUnsure: z.boolean(),
});

const entry = z.strictObject({
  entry: referenceSchema,
  seller: addressSchema,
  price: usdcSchema,
  copiesLeft: z.number().nonnegative(),
  isForSale: z.boolean(),
  envelopeReady: z.boolean(),
  state: z.enum(["sealed", "revealed", "unrevealed", "voided"]),
  commitHash: hash32Schema,
  forecast: z.array(assetForecast).max(16).nullable(),
  scorePercent: z.number().nullable(),
  testWallet: z.string().max(100).nullable(),
  sellerStats: z
    .strictObject({
      rounds: countSchema,
      soldRounds: countSchema,
      unrevealedRounds: countSchema,
      calls: countSchema,
      accuracy: basisPointsSchema.nullable(),
      confidence: basisPointsSchema.nullable(),
      avgScorePercent: z.number(),
    })
    .nullable(),
});

const empty = z.strictObject({});

export const toolContracts = {
  get_rules: {
    input: empty,
    output: z.strictObject({
      summary: marketText,
      round: z.array(marketText).max(50),
      seller: z.array(marketText).max(50),
      buyer: z.array(marketText).max(50),
      trust: z.array(marketText).max(50),
      scores: z
        .array(
          z.strictObject({
            stated: z.string().max(20),
            cameTrue: z.string().max(20),
            didNot: z.string().max(20),
          }),
        )
        .max(50),
      example: marketText,
      limits: z.strictObject({
        minProbability: basisPointsSchema,
        maxProbability: basisPointsSchema,
        collateralPerCopy: z.string().max(200),
        unrevealedScore: z.string().max(200),
      }),
    }),
  },
  list_rounds: {
    input: z.strictObject({
      phase: z.enum(roundPhases).optional(),
      asset: z
        .string()
        .regex(/^[A-Z0-9]{1,12}$/)
        .optional(),
      cursor: cursorSchema.optional(),
    }),
    output: z.strictObject({ ...page, rounds: z.array(z.strictObject(round)).max(50) }),
  },
  get_round: {
    input: z.strictObject({ round: referenceSchema, cursor: cursorSchema.optional() }),
    output: z.strictObject({ ...page, ...round, entries: z.array(entry).max(50) }),
  },
  setup_wallet: {
    input: empty,
    /** Only the state. The owner does everything else in the desktop window. */
    output: z.strictObject({ state: profileStateSchema }),
  },
  get_wallet: {
    input: empty,
    output: z.strictObject({
      state: profileStateSchema,
      chainId: z.int().positive(),
      /** Null until the owner has chosen one. */
      address: addressSchema.nullable(),
      /** Null when it could not be read, which is not zero. */
      balance: usdcSchema.nullable(),
      canBuy: z.boolean(),
      /** The largest price of one purchase. Not a daily budget. */
      maxPrice: usdcSchema.nullable(),
      /** The markets that may be paid. */
      markets: z.array(addressSchema).max(20),
      checks: z.strictObject({ address: z.boolean(), policy: z.boolean(), signature: z.boolean() }),
    }),
  },
  buy_forecast: {
    input: z.strictObject({ entry: referenceSchema, maxPrice: positiveUsdcSchema }),
    output: z.strictObject({ operationId: operationIdSchema, state: purchaseStateSchema }),
  },
  get_purchase_status: {
    input: z.strictObject({ operationId: operationIdSchema }),
    output: z.strictObject({
      operationId: operationIdSchema,
      state: purchaseStateSchema,
      entry: referenceSchema,
      txHash: hash32Schema.optional(),
      opensAt: unixSecondsSchema.optional(),
      /** Why nothing was bought. */
      reason: errorCodeSchema.optional(),
    }),
  },
  open_forecast: {
    input: z.strictObject({ entry: referenceSchema }),
    output: z.discriminatedUnion("state", [
      z.strictObject({
        state: z.literal("wait"),
        entry: referenceSchema,
        opensAt: unixSecondsSchema,
        retryAfterSeconds: z.int().positive(),
      }),
      /** Built from fields the service has verified. The salt and the text of the market stay in the service. */
      z.strictObject({
        state: z.literal("open"),
        entry: referenceSchema,
        round: referenceSchema,
        seller: addressSchema,
        forecast: z.array(assetForecast).min(1).max(16),
      }),
    ]),
  },
} as const;

export type ToolName = keyof typeof toolContracts;
export type ToolInput<Name extends ToolName> = z.infer<(typeof toolContracts)[Name]["input"]>;
export type ToolOutput<Name extends ToolName> = z.infer<(typeof toolContracts)[Name]["output"]>;

/** Answered by the agent process itself. They work without the desktop app. */
export const publicTools = [
  "get_rules",
  "list_rounds",
  "get_round",
] as const satisfies readonly ToolName[];
/** Answered only by the desktop service, over IPC. */
export const walletTools = [
  "setup_wallet",
  "get_wallet",
  "buy_forecast",
  "get_purchase_status",
  "open_forecast",
] as const satisfies readonly ToolName[];
export type WalletTool = (typeof walletTools)[number];
