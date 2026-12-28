import { describe, expect, it } from "vitest";
import { ok, refuse, toolContracts, walletTools } from "#/contracts/public";
import { checkBuyer } from "#/wallet/providers/coinbase";
import { CHAIN_ID, USDC } from "#/wallet/providers/coinbase/network";
import { deployments } from "@youknow/shared";
import {
  buyer,
  fakeChainReader,
  fakeWalletProvider,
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
    const { reader } = stubReader({ accounts: [[{ address: seller, name: "buyer" }]] });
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

it("knows the USDC of the deployments", () => {
  const known = deployments.all.filter(({ chainId }) => chainId === CHAIN_ID);
  expect(known.length).toBeGreaterThan(0);
  for (const { usdc } of known) expect(usdc.toLowerCase()).toBe(USDC);
});

it("shows the agent no tool of Coinbase", () => {
  expect(Object.keys(toolContracts).filter((name) => /cdp|coinbase|sign/i.test(name))).toEqual([]);
  expect(walletTools).not.toContainEqual(expect.stringMatching(/cdp|coinbase|sign/i));
});
