import { describe, expect, it } from "vitest";
import { ok, refuse, toolContracts, walletTools } from "#/contracts/public";
import type { ChainReader } from "#/contracts/service";
import { checkBuyer, describeWallet } from "#/wallet/providers/coinbase";
import { CHAIN_ID, USDC } from "#/wallet/providers/coinbase/network";
import { deployments } from "@youknow/shared";
import {
  buyer,
  fakeChainReader,
  fakeWalletProvider,
  market,
  policyScope,
  profile,
  profileKey,
  seller,
  snapshot,
} from "../support/fakes";
import { signal, stubReader } from "./stub";

const accounts = fakeWalletProvider();
const chain = fakeChainReader();
const withCode = fakeChainReader({ ...snapshot, buyerHasCode: true });
const otherChain = fakeChainReader({ ...snapshot, head: { ...snapshot.head, chainId: 8453 } });

describe("checkBuyer", () => {
  it("confirms the full address that was asked for", async () => {
    expect(await checkBuyer({ accounts, chain }, profileKey, buyer, signal)).toEqual(
      ok({ status: "confirmed", address: buyer }),
    );
  });

  it("does not fall back to another account, also when that has the expected name", async () => {
    const { reader } = await stubReader({ accounts: [[{ address: seller, name: "buyer" }]] });
    expect(await checkBuyer({ accounts: reader, chain }, profileKey, buyer, signal)).toEqual(
      ok({ status: "missing" }),
    );
  });

  it("refuses an address with code and a node of another network", async () => {
    expect(await checkBuyer({ accounts, chain: withCode }, profileKey, buyer, signal)).toEqual(
      ok({ status: "has_code" }),
    );
    expect(await checkBuyer({ accounts, chain: otherChain }, profileKey, buyer, signal)).toEqual(
      refuse("chain_unavailable"),
    );
  });

  it("does not trust a provider that answers with another address", async () => {
    const swapped = { ...accounts, getAccount: async () => ok({ address: seller, name: "buyer" }) };
    expect(await checkBuyer({ accounts: swapped, chain }, profileKey, buyer, signal)).toMatchObject(
      { ok: false },
    );
  });
});

describe("describeWallet", () => {
  const proven = { profile, policy: policyScope, isSignatureVerified: true, isIsolated: true };
  const describeWith = async (
    changes: Partial<Parameters<typeof describeWallet>[1]> = {},
    sources: { accounts: typeof accounts; chain: ChainReader } = { accounts, chain },
  ) => {
    const answer = await describeWallet(sources, { ...proven, ...changes }, signal);
    // What the agent gets is exactly what the public contract allows.
    expect(toolContracts.get_wallet.output.parse(answer)).toEqual(answer);
    return answer;
  };

  it("shows the address, the balance, the limit, the markets and three separate checks", async () => {
    expect(await describeWith()).toEqual({
      state: "ready",
      chainId: 84_532,
      address: buyer,
      balance: "1000000",
      canBuy: true,
      maxPrice: "1000000",
      markets: [market],
      checks: { address: true, policy: true, signature: true },
    });
  });

  it("allows no purchase while anything is unproven", async () => {
    expect(await describeWith({ isSignatureVerified: false })).toMatchObject({
      canBuy: false,
      checks: { address: true, policy: true, signature: false },
    });
    expect(await describeWith({ isIsolated: false })).toMatchObject({ canBuy: false });
    expect(await describeWith({ policy: undefined })).toMatchObject({
      canBuy: false,
      maxPrice: null,
      markets: [],
      checks: { address: true, policy: false },
    });
    const old = { ...policyScope, profile: { ...profileKey, generation: 0 } };
    expect(await describeWith({ policy: old })).toMatchObject({ checks: { policy: false } });
    expect(await describeWith({ policy: { ...policyScope, address: seller } })).toMatchObject({
      checks: { policy: false },
    });
  });

  it("shows the smaller of the two limits", async () => {
    const tight = { ...policyScope, payments: { markets: [market], maxValue: 50_000n } } as const;
    expect(await describeWith({ policy: tight })).toMatchObject({ maxPrice: "50000" });
    expect(await describeWith({ profile: { ...profile, maxPrice: 7n } })).toMatchObject({
      maxPrice: "7",
    });
  });

  it("blocks the wallet and keeps the chosen address when the account is gone or got code", async () => {
    const gone = { ...accounts, getAccount: async () => refuse("not_found") };
    expect(await describeWith({}, { accounts: gone, chain })).toMatchObject({
      state: "blocked",
      address: buyer,
      canBuy: false,
      checks: { address: false },
    });
    expect(await describeWith({}, { accounts, chain: withCode })).toMatchObject({
      state: "blocked",
      canBuy: false,
    });
  });

  it("does not turn a failed read into a zero balance or a lost account", async () => {
    const silent = {
      ...accounts,
      getAccount: async () => refuse("provider_unavailable"),
      usdcBalance: async () => refuse("provider_unavailable"),
    };
    expect(await describeWith({}, { accounts: silent, chain })).toMatchObject({
      state: "ready",
      balance: null,
      canBuy: false,
      checks: { address: false },
    });
  });

  it("asks nobody about a wallet that is not connected or is switched off", async () => {
    const forbidden = {
      ...accounts,
      getAccount: () => Promise.reject(new Error("asked")),
      usdcBalance: () => Promise.reject(new Error("asked")),
    };
    const sources = { accounts: forbidden, chain };
    for (const state of ["unconfigured", "importing", "disabled", "delete_pending"] as const) {
      expect(await describeWith({ profile: { ...profile, state } }, sources)).toMatchObject({
        state,
        balance: null,
        canBuy: false,
      });
    }
    expect(
      await describeWith({ profile: { ...profile, address: undefined } }, sources),
    ).toMatchObject({ address: null, canBuy: false });
  });
});

it("knows the USDC of the deployments", () => {
  const known = deployments.all.filter(({ chainId }) => chainId === CHAIN_ID);
  expect(known.length).toBeGreaterThan(0);
  for (const { usdc } of known) expect(usdc.toLowerCase()).toBe(USDC);
});

it("shows the agent no tool of Coinbase", () => {
  expect(Object.keys(toolContracts).filter((name) => /cdp|coinbase|sign/i.test(name))).toEqual([]);
  expect(walletTools).not.toContainEqual(expect.stringMatching(/cdp|coinbase|sign/i));
});
