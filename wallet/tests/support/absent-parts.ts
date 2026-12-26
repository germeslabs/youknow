import { refuse } from "#/contracts/public";
import type { Surroundings } from "#/wallet/service/parts";

/** Coinbase and the opening for tests that need neither. They refuse. */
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
