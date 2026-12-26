import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { CDP_NETWORK } from "./network";

const page = { pageSize: { type: "integer" }, pageToken: { type: "string" } };
const networks = ["base", CDP_NETWORK, "ethereum", "arbitrum", "polygon", "optimism"];
const groupType = { type: "string", enum: ["project", "entity"] };

/**
 * The only tools of CDP MCP that this client can call, with the arguments that the pinned version declares. The other
 * 156, among them signing, sending, export and changes of policies, cannot be named. Adding one is a security decision.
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
export type ReadTool = keyof typeof readTools;

export type ReadArguments = {
  cdp_evm_accounts_list: { pageToken?: string };
  cdp_evm_accounts_get: { address: string };
  cdp_data_evm_token_balances: {
    network: typeof CDP_NETWORK;
    address: string;
    pageToken?: string;
  };
  cdp_policy_engine_policies_list: { scope: "project"; pageToken?: string };
  cdp_policy_engine_policies_get: { policyId: string };
};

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
export function hasKnownShape(toolList: unknown): boolean {
  const list = toolListSchema.safeParse(toolList);
  if (!list.success) return false;
  return Object.entries(readTools).every(([name, expected]) => {
    const [tool, ...others] = list.data.tools.filter((candidate) => candidate.name === name);
    const input = inputSchema.safeParse(tool?.inputSchema);
    return (
      others.length === 0 &&
      input.success &&
      isDeepStrictEqual(input.data, { type: "object", ...expected })
    );
  });
}
