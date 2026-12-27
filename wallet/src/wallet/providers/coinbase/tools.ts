import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { CDP_NETWORK } from "./network";

const page = { pageSize: { type: "integer" }, pageToken: { type: "string" } };
const networks = ["base", CDP_NETWORK, "ethereum", "arbitrum", "polygon", "optimism"];
const groupType = { type: "string", enum: ["project", "entity"] };

/**
 * The only tools of CDP MCP that this client can call, with the arguments that the pinned version declares. The others,
 * among them raw hashes, sending, export and changes of policies, cannot be named. Adding one is a security decision.
 */
export const readTools = {
  cdp_evm_accounts_list: { properties: page, required: [] },
  cdp_evm_accounts_get: { properties: { address: { type: "string" } }, required: ["address"] },
  cdp_data_evm_token_balances: {
    properties: {
      network: { type: "string", enum: networks },
      address: { type: "string" },
      ...page,
    },
    required: ["network", "address"],
  },
  cdp_policy_engine_policies_list: {
    properties: { groupType, ...page, scope: { type: "string", enum: ["project", "account"] } },
    required: [],
  },
  cdp_policy_engine_policies_get: {
    properties: { policyId: { type: "string" }, groupType },
    required: ["policyId"],
  },
} as const;
/** Of a process that the host has opened for one signature. It has the Wallet Secret, so it gets no other tool. */
export const signTools = {
  cdp_evm_accounts_sign_typed_data: {
    properties: {
      address: { type: "string" },
      domain: { type: "object" },
      types: { type: "object" },
      primaryType: { type: "string" },
      message: { type: "object" },
    },
    required: ["address", "domain", "types", "primaryType", "message"],
  },
  cdp_evm_accounts_sign_message: {
    properties: { address: { type: "string" }, message: { type: "string" } },
    required: ["address", "message"],
  },
} as const;

export type ToolArguments = {
  cdp_evm_accounts_list: { pageToken?: string };
  cdp_evm_accounts_get: { address: string };
  cdp_data_evm_token_balances: {
    network: typeof CDP_NETWORK;
    address: string;
    pageToken?: string;
  };
  cdp_policy_engine_policies_list: { scope: "project"; pageToken?: string };
  cdp_policy_engine_policies_get: { policyId: string };
  cdp_evm_accounts_sign_typed_data: { address: string } & TypedData;
  cdp_evm_accounts_sign_message: { address: string; message: string };
};
export type Tool = keyof ToolArguments;
export type ToolShapes<Name extends Tool> = Readonly<Record<Name, object>>;

/** The part of a typed-data call that `toTypedData` of `src/security` makes from a checked order. */
export type TypedData = { domain: object; types: object; primaryType: string; message: object };

const toolListSchema = z.strictObject({
  tools: z.array(z.object({ name: z.string(), inputSchema: z.unknown() })).max(1000),
});
const inputSchema = z.strictObject({
  type: z.literal("object"),
  properties: z.record(
    z.string(),
    // Drops the texts: a description or an example may change.
    z.object({ type: z.string(), enum: z.array(z.string()).optional() }),
  ),
  required: z.array(z.string()).default([]),
});

/** Whether every tool we call is there once and takes exactly the arguments we know. */
export function hasKnownShape(toolList: unknown, expectedTools: ToolShapes<never>): boolean {
  const list = toolListSchema.safeParse(toolList);
  if (!list.success) return false;
  return Object.entries<object>(expectedTools).every(([name, expected]) => {
    const [tool, ...others] = list.data.tools.filter((candidate) => candidate.name === name);
    const input = inputSchema.safeParse(tool?.inputSchema);
    return (
      others.length === 0 &&
      input.success &&
      isDeepStrictEqual(input.data, { type: "object", ...expected })
    );
  });
}
