import { refuse } from "#/contracts/public";
import type { Surroundings } from "./parts";

/**
 * Stand-ins for what this branch does not have yet. They refuse, so nothing looks as if it worked. `main.ts` takes the
 * real one once it is merged: Coinbase from W09.
 */
export const absentParts: Pick<Surroundings, "provider"> = {
  provider: () => ({
    listAccounts: async () => refuse("provider_unavailable"),
    getAccount: async () => refuse("provider_unavailable"),
    usdcBalance: async () => refuse("provider_unavailable"),
    readPolicies: async () => refuse("provider_unavailable"),
    signPayment: async () => refuse("provider_unavailable"),
    signOpening: async () => refuse("provider_unavailable"),
  }),
};
