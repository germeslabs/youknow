import { join } from "node:path";
import { deployments } from "@youknow/shared";
import { type MarketClient, refuse } from "#/contracts/public";
import type { Clock, MarketService, PolicyVerifier, WalletService } from "#/contracts/service";
import { BASE_SEPOLIA } from "#/security/network";
import { orderValidator } from "#/security/order-validator";
import type { WalletChainReader } from "#/wallet/blockchain/chain-reader";
import { createPolicyVerifier, MAX_RULE_VALUE, pinMarkets } from "#/wallet/policies";
import { createSigningCoordinator, type SigningCoordinator } from "#/wallet/signing";
import { openJournal } from "#/wallet/storage";
import { openProfileStore } from "#/wallet/storage/profiles";
import { PROFILE_ID } from "./profile";
import { createProfileLifecycle, type ProfileLifecycle } from "./profile-lifecycle";
import { createPurchases, type PurchaseDependencies } from "./purchase";
import type { ServiceParts, Wallet, WalletContext } from "./service";
import { watchJournal } from "./watch-journal";

/** What is outside this process, besides the native host. A test brings its own. */
export type Surroundings = {
  /** For the journal and the record of the profile. It belongs to the user alone and exists already. */
  folder: string;
  chain: WalletChainReader;
  rules: Pick<MarketClient, "get_rules">;
  market: Pick<MarketService, "readListing" | "prepareBuy" | "submitBuy">;
  provider: ServiceParts["provider"];
  openForecast: (parts: {
    policies: PolicyVerifier;
    coordinator: SigningCoordinator;
    currentProfile: ProfileLifecycle["currentProfile"];
  }) => WalletService["open_forecast"];
  clock: Clock;
  wait: PurchaseDependencies["wait"];
  /** Whether a test signature has proven that only this app can sign on this computer. Without it nothing is bought. */
  hasTestSignature: boolean;
};

/** The real parts of the service, connected with each other. */
export const createParts = (around: Surroundings): ServiceParts => ({
  provider: around.provider,
  policies: (provider) => {
    const pinned = pinMarkets(deployments);
    return pinned
      ? createPolicyVerifier({ provider, pinned })
      : { resolve: async () => refuse("policy_unverified") };
  },
  wallet: (context) => createWallet(around, context),
});

function openFiles({ folder, clock }: Surroundings, installationId: string) {
  const store = openProfileStore({ path: join(folder, "profiles.sqlite"), clock });
  if (!store.ok) return undefined;
  const saved = store.value.load({ installationId, profileId: PROFILE_ID });
  // Once a wallet was connected, a missing journal can hide a payment that is still open.
  const mayCreate = saved.ok && saved.value === undefined;
  const journal =
    saved.ok && openJournal({ path: join(folder, "journal.sqlite"), mayCreate, clock });
  if (journal && journal.ok) return { store: store.value, journal: journal.value };
  store.value.close();
  return undefined;
}

function createWallet(around: Surroundings, context: WalletContext): Wallet {
  const { chain, market, rules, clock, wait, hasTestSignature } = around;
  const { installationId, host, provider, policies, endSessions, paymentsChanged } = context;
  const files = openFiles(around, installationId);
  const refuseStorage = () => refuse("storage_unavailable");

  const lifecycle = whenProven(
    hasTestSignature,
    createProfileLifecycle({
      installationId,
      profileId: PROFILE_ID,
      chainId: BASE_SEPOLIA,
      maxPrice: MAX_RULE_VALUE,
      // Without its files the wallet stays blocked, and the window says why.
      store: files?.store ?? { load: refuseStorage, save: refuseStorage },
      listUnresolved: files?.journal.listUnresolved ?? (async () => refuseStorage()),
      host,
      provider,
      policies,
      chain,
      reviewSpending: chain.reviewSpending,
      stopSigning: () => stopSigning(),
      endSessions,
    }),
  );
  const { currentProfile, maySpend } = lifecycle;
  const coordinator = createSigningCoordinator({
    host,
    provider,
    policies,
    chain,
    validator: orderValidator,
    currentProfile,
    maySpend,
    clock,
  });
  const purchases =
    files &&
    createPurchases({
      rules,
      market,
      chain,
      signer: coordinator,
      journal: watchJournal(files.journal, paymentsChanged),
      host,
      currentProfile,
      clock,
      wait,
    });
  function stopSigning(): void {
    purchases?.stop({ profileId: PROFILE_ID });
    coordinator.invalidate({ profileId: PROFILE_ID });
  }

  return {
    lifecycle,
    buy_forecast: purchases?.buy_forecast ?? (async () => refuseStorage()),
    get_purchase_status: purchases?.get_purchase_status ?? (async () => refuseStorage()),
    open_forecast: around.openForecast({ policies, coordinator, currentProfile }),
    resume: async () => {
      await purchases?.resume();
    },
    disconnected: (connectionId) => coordinator.invalidate({ connectionId }),
    close: () => {
      coordinator.invalidate("all");
      // The process ends right after this. The journal is made for an end at any moment, so nothing waits here.
      void purchases?.close();
      files?.journal.close();
      files?.store.close();
    },
  };
}

/** Without the test signature the wallet can be set up and looked at, and nothing gets a profile to pay or to sign with. */
function whenProven(isProven: boolean, lifecycle: ProfileLifecycle): ProfileLifecycle {
  if (isProven) return lifecycle;
  return {
    ...lifecycle,
    view: () => {
      const view = lifecycle.view();
      return view.state === "ready" ? { ...view, state: "blocked" } : view;
    },
    currentProfile: (key) => {
      const profile = lifecycle.currentProfile(key);
      return profile.ok ? refuse("isolation_unverified") : profile;
    },
    maySpend: async (key) => {
      const permission = await lifecycle.maySpend(key);
      return permission.ok ? refuse("isolation_unverified") : permission;
    },
  };
}
