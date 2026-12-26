import { z } from "zod";
import {
  toolContracts,
  type ToolInput,
  type ToolOutput,
  type WalletTool,
  walletTools,
  wireErrorSchema,
} from "#/contracts/public";

/**
 * Version 1 of the private channel between the agent process and the desktop service, described in
 * docs/specs/wallet/local-contract.md. The native host carries the messages and verifies the process, and the wallet
 * service answers them. `tests/vectors/ipc-v1.json` holds the messages that must be accepted or refused.
 */
export const IPC_VERSION = 1;

const requestIdSchema = z.string().regex(/^[0-9a-f]{32}$/);
/** Good only on the connection that got it. It is not a password: the service verifies the process itself. */
const sessionSchema = z.string().regex(/^[0-9a-f]{64}$/);
const nameSchema = z.string().regex(/^[0-9a-zA-Z_-]{1,64}$/);

const head = { v: z.literal(IPC_VERSION), id: requestIdSchema };

export const helloSchema = z.strictObject({
  ...head,
  op: z.literal("hello"),
  payload: z.strictObject({ installationId: nameSchema, profileId: nameSchema }),
});

const cancelSchema = z.strictObject({
  ...head,
  op: z.literal("cancel"),
  session: sessionSchema,
  payload: z.strictObject({ requestId: requestIdSchema }),
});

const callSchema = <Op extends WalletTool, Input extends z.ZodType>(
  op: Op,
  { input }: { input: Input },
) => z.strictObject({ ...head, op: z.literal(op), session: sessionSchema, payload: input });

export const requestSchema = z.discriminatedUnion("op", [
  helloSchema,
  cancelSchema,
  callSchema("setup_wallet", toolContracts.setup_wallet),
  callSchema("get_wallet", toolContracts.get_wallet),
  callSchema("buy_forecast", toolContracts.buy_forecast),
  callSchema("get_purchase_status", toolContracts.get_purchase_status),
  callSchema("open_forecast", toolContracts.open_forecast),
]);
export type IpcRequest = z.infer<typeof requestSchema>;
export type IpcOperation = IpcRequest["op"];

const results = {
  hello: z.strictObject({ session: sessionSchema, generation: z.int().nonnegative() }),
  /** Says only that the wish has arrived. The answer to the call itself tells whether it came in time. */
  cancel: z.strictObject({ outcome: z.enum(["requested", "unknown"]) }),
  setup_wallet: toolContracts.setup_wallet.output,
  get_wallet: toolContracts.get_wallet.output,
  buy_forecast: toolContracts.buy_forecast.output,
  get_purchase_status: toolContracts.get_purchase_status.output,
  open_forecast: toolContracts.open_forecast.output,
} as const satisfies Record<IpcOperation, z.ZodType>;

export type IpcPayload<Op extends IpcOperation> = Op extends WalletTool
  ? ToolInput<Op>
  : Extract<IpcRequest, { op: Op }>["payload"];
export type IpcResult<Op extends IpcOperation> = Op extends WalletTool
  ? ToolOutput<Op>
  : z.infer<(typeof results)[Op]>;

const refusal = <Op extends z.ZodType>(op: Op) =>
  z.strictObject({ ...head, op, ok: z.literal(false), error: wireErrorSchema });

/**
 * Strict in both directions. A field that is not in the schema, such as a signature or a key, makes the whole answer
 * invalid: the service does not send it, and the agent process does not pass it on.
 */
export const responseSchema = <Op extends IpcOperation>(op: Op) =>
  z.discriminatedUnion("ok", [
    z.strictObject({ ...head, op: z.literal(op), ok: z.literal(true), result: results[op] }),
    refusal(z.literal(op)),
  ]);

export type IpcResponse<Op extends IpcOperation = IpcOperation> = { v: 1; id: string; op: Op } & (
  | { ok: true; result: IpcResult<Op> }
  | { ok: false; error: z.infer<typeof wireErrorSchema> }
);

/** Undefined for anything that is not exactly an answer to this operation. */
export function parseResponse<Op extends IpcOperation>(
  op: Op,
  message: unknown,
): IpcResponse<Op> | undefined {
  const parsed = responseSchema(op).safeParse(message);
  // The compiler cannot follow a schema that is chosen by a type parameter.
  return parsed.success ? (parsed.data as IpcResponse<Op>) : undefined;
}

/** Enough to answer a peer of another version, whose other fields we cannot know. */
export const anyVersionSchema = z.looseObject({
  v: z.int(),
  id: requestIdSchema,
  op: z.string().max(64),
});

/** To refuse an operation that we do not have, for example to a peer of another version. */
export const refusalSchema = refusal(z.string().max(64));

export const isWalletTool = (op: string): op is WalletTool =>
  (walletTools as readonly string[]).includes(op);
