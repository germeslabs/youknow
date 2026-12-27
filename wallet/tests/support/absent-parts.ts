import { refuse } from "#/contracts/public";
import type { Surroundings } from "#/wallet/service/parts";

/** Coinbase for tests that do not need it. It refuses. */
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
