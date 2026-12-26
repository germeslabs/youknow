import { refuse } from "#/contracts/public";
import type { ServiceParts } from "./service";

/**
 * Stand-ins for what this branch does not have yet. They refuse, so nothing looks as if it worked. `main.ts` takes the
 * real parts as they are merged: Coinbase from W09, the policies from W10, purchases and openings from W14 and W16.
 */
export const absentParts: ServiceParts = {
  provider: () => ({
    listAccounts: async () => refuse("provider_unavailable"),
    getAccount: async () => refuse("provider_unavailable"),
    usdcBalance: async () => refuse("provider_unavailable"),
    readPolicies: async () => refuse("provider_unavailable"),
    signPayment: async () => refuse("provider_unavailable"),
    signOpening: async () => refuse("provider_unavailable"),
  }),
  policies: () => ({ resolve: async () => refuse("policy_unverified") }),
  purchases: ({ profile }) => ({
    resume: async () => {},
    disconnected: () => {},
    invalidated: () => {},
    close: () => {},
    buy_forecast: async () => refuse(profile.whyNoMoney()),
    // No purchase can have been made.
    get_purchase_status: async () => refuse("not_found"),
    open_forecast: async () => refuse(profile.whyNoMoney()),
  }),
};
