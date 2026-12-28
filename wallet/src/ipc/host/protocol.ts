import { z } from "zod";
import {
  addressSchema,
  hash32Schema,
  positiveUsdcSchema,
  profileStateSchema,
  referenceSchema,
  unixSecondsSchema,
  wireErrorSchema,
} from "#/contracts/public";

/**
 * Version 1 of the channel between the wallet service and the native host, described in
 * docs/specs/wallet/local-contract.md. The agent process and the page of the window cannot import this folder.
 * The other end is Rust: `tests/vectors/host-v1.json` holds the messages that both sides must accept or refuse.
 */
export const HOST_VERSION = 1;

/** A list of the tools of the CLI is much larger than anything an agent sends. */
export const MAX_HOST_FRAME_BYTES = 4 * 1024 * 1024;

const idSchema = z.string().regex(/^[0-9a-f]{32}$/);
/** Made by the host for one start of the service. It keeps a message of an earlier start out. */
const bindingSchema = z.string().regex(/^[0-9a-f]{64}$/);
const nameSchema = z.string().regex(/^[0-9a-zA-Z_-]{1,64}$/);
/** Unix seconds as a decimal string, as in the signed fields. */
const secondsTextSchema = z.string().regex(/^[1-9]\d{0,14}$/);
const nothing = z.strictObject({});

export const profileKeySchema = z.strictObject({
  installationId: nameSchema,
  profileId: nameSchema,
  generation: z.int().positive(),
});

/** One message of the MCP client for the CLI, or back. The host also checks the method, the tool and its arguments. */
const cdpMessageSchema = z
  .looseObject({ jsonrpc: z.literal("2.0") })
  .refine((message) => !hasCredential(message), {
    message: "A credential in a message of the CLI",
  });
/** The host does not read it. `src/ipc/protocol.ts` has its schemas. */
const agentMessageSchema = z.record(z.string(), z.unknown());

/** Fields, never typed data or a text to sign: the host builds both itself, so the owner signs what the window showed. */
const paymentSchema = z.strictObject({
  kind: z.literal("pay"),
  /** A text of the market. It is compared and never shown. */
  orderId: z.string().min(1).max(100),
  entry: referenceSchema,
  roundId: z.string().regex(/^[1-9]\d{0,77}$/),
  seller: addressSchema,
  commitHash: hash32Schema,
  usdc: addressSchema,
  authorization: z.strictObject({
    from: addressSchema,
    to: addressSchema,
    value: positiveUsdcSchema,
    validAfter: z.literal("0"),
    validBefore: secondsTextSchema,
    nonce: hash32Schema,
  }),
});
const openingSchema = z.strictObject({
  kind: z.literal("open"),
  entry: referenceSchema,
  buyer: addressSchema,
  expiresAt: secondsTextSchema,
});

/** `tests/vectors/host-v1.json` has the examples of the host. */
export const approvalSchema = z.strictObject({
  requestId: idSchema,
  caller: z.strictObject({
    connectionId: nameSchema,
    client: z.enum(["codex", "claude-code"]),
    profile: profileKeySchema,
  }),
  policyRevision: z.string().min(1).max(200),
  /** Unix seconds. After it the decision is void. */
  deadline: unixSecondsSchema,
  action: z.discriminatedUnion("kind", [paymentSchema, openingSchema]),
});

type Operations = Record<string, { payload: z.ZodType; result: z.ZodType }>;

/** Native work that the service asks the host for. No answer has a credential, a file name or a path. */
export const hostOperations = {
  /** Everything that the window shows. The host checks it against the schema of the page, `desktop/src/view.ts`. */
  publish_view: {
    payload: z.strictObject({ view: z.record(z.string(), z.unknown()) }),
    result: nothing,
  },
  show_window: {
    payload: z.strictObject({ view: z.enum(["setup", "settings"]) }),
    result: nothing,
  },
  /** Whether wallet actions may be on for this connection. Without a proof the answer is `reads_only`. */
  readiness: {
    payload: z.strictObject({ connectionId: nameSchema }),
    result: z.discriminatedUnion("mode", [
      z.strictObject({ mode: z.literal("wallet") }),
      z.strictObject({
        mode: z.literal("reads_only"),
        reason: z.enum(["unsupported_mode", "unproven_isolation"]),
      }),
    ]),
  },
  credential_state: {
    payload: z.strictObject({ profileId: nameSchema }),
    result: z.strictObject({
      active: z.strictObject({ profile: profileKeySchema, address: addressSchema }).nullable(),
      staged: profileKeySchema.nullable(),
      isDamaged: z.boolean().optional(),
      hasLeftovers: z.boolean().optional(),
    }),
  },
  /** Opens the native file picker and keeps the set next to the active one. */
  import_credentials: {
    payload: z.strictObject({ profileId: nameSchema }),
    result: z.strictObject({ staged: profileKeySchema }),
  },
  commit_credentials: {
    payload: z.strictObject({ profile: profileKeySchema, address: addressSchema }),
    result: nothing,
  },
  erase_credentials: { payload: z.strictObject({ profile: profileKeySchema }), result: nothing },
  /** Takes our entry for this profile out of the settings of Codex and Claude Code. Fine when there is none. */
  remove_bindings: { payload: z.strictObject({ profileId: nameSchema }), result: nothing },
  /** Shows the native prompt and verifies the owner. The host keeps the request and allows exactly this one, once. */
  request_approval: {
    payload: approvalSchema,
    result: z.strictObject({ expiresAt: unixSecondsSchema }),
  },
  /** Closes the prompt, voids an unused approval and stops the signing process. */
  withdraw_approvals: {
    payload: z.discriminatedUnion("scope", [
      z.strictObject({ scope: z.literal("request"), requestId: idSchema }),
      z.strictObject({ scope: z.literal("connection"), connectionId: nameSchema }),
      z.strictObject({ scope: z.literal("profile"), profileId: nameSchema }),
      z.strictObject({ scope: z.literal("all") }),
    ]),
    result: nothing,
  },
  /**
   * Starts the pinned CLI and gives it the credentials for this purpose. `sign` repeats the whole
   * request: the host compares it with the approved one, uses the approval up and lets only its own signing call through.
   */
  open_cdp: {
    payload: z.discriminatedUnion("purpose", [
      z.strictObject({ purpose: z.literal("read_account"), profile: profileKeySchema }),
      z.strictObject({ purpose: z.literal("sign"), request: approvalSchema }),
    ]),
    result: z.strictObject({ cdpId: idSchema }),
  },
  /**
   * One message to the CLI and the one message that answers it, or null after a notification. The host refuses a method,
   * a tool or arguments that the purpose does not allow. After an error the connection is closed.
   */
  cdp_exchange: {
    payload: z.strictObject({ cdpId: idSchema, message: cdpMessageSchema }),
    result: z.strictObject({ message: cdpMessageSchema.nullable() }),
  },
  close_cdp: { payload: z.strictObject({ cdpId: idSchema }), result: nothing },
  agent_send: {
    payload: z.strictObject({ connectionId: nameSchema, message: agentMessageSchema }),
    result: nothing,
  },
  agent_close: { payload: z.strictObject({ connectionId: nameSchema }), result: nothing },
} as const satisfies Operations;

/** What the host tells the service or asks it for the window. */
export const serviceOperations = {
  /** The first message after the start. Its `binding` is the one of all later messages, in both directions. */
  start: { payload: z.strictObject({ installationId: nameSchema }), result: nothing },
  /** What `client` says comes from the system, not from the process. Null when the host could not prove it. */
  agent_opened: {
    payload: z.strictObject({
      connectionId: nameSchema,
      client: z.enum(["codex", "claude-code"]).nullable(),
    }),
    result: nothing,
  },
  agent_message: {
    payload: z.strictObject({ connectionId: nameSchema, message: agentMessageSchema }),
    result: nothing,
  },
  agent_closed: { payload: z.strictObject({ connectionId: nameSchema }), result: nothing },
  /** Every approval and check for the profile is void from now on. */
  invalidate: {
    payload: z.strictObject({
      profileId: nameSchema,
      reason: z.enum(["locked", "user_changed", "profile_changed"]),
    }),
    result: nothing,
  },
  /** A button of the window. The new state comes back with `publish_view`. */
  window_action: {
    payload: z.strictObject({
      profileId: nameSchema,
      /** Of the view that the owner saw. An action on an older one is refused. */
      generation: z.int().nonnegative(),
      action: z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("import") }),
        z.strictObject({ kind: z.literal("choose_address"), address: addressSchema }),
        z.strictObject({ kind: z.literal("reconnect") }),
        z.strictObject({ kind: z.literal("disconnect") }),
        z.strictObject({ kind: z.literal("delete") }),
      ]),
    }),
    result: z.strictObject({ state: profileStateSchema }),
  },
  /** Finish what cannot be repeated and exit. */
  stop: { payload: nothing, result: nothing },
} as const satisfies Operations;

type Table = typeof hostOperations | typeof serviceOperations;
export type HostOperations = typeof hostOperations;
export type ServiceOperations = typeof serviceOperations;
export type PayloadOf<Ops extends Operations, Op extends keyof Ops> = z.infer<Ops[Op]["payload"]>;
export type ResultOf<Ops extends Operations, Op extends keyof Ops> = z.infer<Ops[Op]["result"]>;
export type ApprovalPayload = z.infer<typeof approvalSchema>;

const head = { v: z.literal(HOST_VERSION), id: idSchema, binding: bindingSchema };

/** Undefined for anything that is not exactly a request for an operation of the table. */
export function parseHostRequest(operations: Table, message: unknown) {
  const start = z.looseObject({ ...head, op: z.string() }).safeParse(message);
  if (!start.success || !Object.hasOwn(operations, start.data.op)) return undefined;
  const { payload } = (operations as Operations)[start.data.op] as Operations[string];
  const parsed = z.strictObject({ ...head, op: z.string(), payload }).safeParse(message);
  return parsed.success ? parsed.data : undefined;
}

/** Undefined for anything that is not exactly an answer to this operation. */
export function parseHostResponse(operations: Table, op: string, message: unknown) {
  if (!Object.hasOwn(operations, op)) return undefined;
  const { result } = (operations as Operations)[op] as Operations[string];
  const parsed = z
    .discriminatedUnion("ok", [
      z.strictObject({ ...head, op: z.literal(op), ok: z.literal(true), result }),
      z.strictObject({ ...head, op: z.literal(op), ok: z.literal(false), error: wireErrorSchema }),
    ])
    .safeParse(message);
  return parsed.success ? parsed.data : undefined;
}

const credentialName = /^(?:cdp_?)?(?:api_?)?(?:key_?secret|key_?id|wallet_?secret|private_?key)$/i;
const credentialText =
  /-----BEGIN [A-Z ]*PRIVATE KEY|"(?:cdp_?)?(?:api_?)?(?:key_?secret|key_?id|wallet_?secret|private_?key)"\s*:\s*"[^"]/i;

/**
 * A second net for the only free-form messages of this channel. It knows names and the PEM form, not every secret: what
 * really keeps credentials out is that the host never puts them into a message.
 */
export function hasCredential(value: unknown): boolean {
  if (typeof value === "string") return credentialText.test(value.replaceAll("\\", ""));
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(
    ([name, inner]) =>
      (typeof inner === "string" && inner !== "" && credentialName.test(name)) ||
      hasCredential(inner),
  );
}
