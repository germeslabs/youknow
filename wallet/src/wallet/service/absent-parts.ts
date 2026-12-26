import { refuse } from "#/contracts/public";
import type { Surroundings } from "./parts";

/**
 * Stand-ins for what this branch does not have yet. They refuse, so nothing looks as if it worked. `main.ts` takes the
 * real parts as they are merged: Coinbase from W09 and the opening from W15.
 */
export const absentParts: Pick<Surroundings, "provider" | "openForecast"> = {
  provider: () => ({
    listAccounts: async () => refuse("provider_unavailable"),
    getAccount: async () => refuse("provider_unavailable"),
    usdcBalance: async () => refuse("provider_unavailable"),
    readPolicies: async () => refuse("provider_unavailable"),
    signPayment: async () => refuse("provider_unavailable"),
    signOpening: async () => refuse("provider_unavailable"),
  }),
  openForecast:
    ({ currentProfile }) =>
    async ({ profile }) => {
      const wallet = currentProfile(profile);
      return wallet.ok ? refuse("internal") : wallet;
    },
};
