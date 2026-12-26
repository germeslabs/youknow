import { deployments, youKnowMarketAbis } from "@youknow/shared";
import {
  type Abi,
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeFunctionResult,
  erc20Abi,
  type Hex,
  multicall3Abi,
  parseAbi,
  toHex,
} from "viem";
import { baseSepolia } from "viem/chains";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createChainReader, openChainReader } from "#/wallet/blockchain/chain-reader";
import { buyer, fakeClock, seller } from "../support/fakes";

const { current } = deployments;
if (!current) throw new Error("No deployment to test with");
const { market, usdc } = current;
const usdcAbi = [
  ...erc20Abi,
  ...parseAbi(["function authorizationState(address, bytes32) view returns (bool)"]),
];
const now = 1_800_000_000n;
const nonce = `0x${"a1".repeat(32)}` as const;
const commitHash = `0x${"c0".repeat(32)}` as const;
const question = { entry: { chainId: 84_532, market, id: 7n }, buyer, nonce };

const values = {
  getEntry: {
    seller,
    roundId: 3n,
    status: 1,
    payoutClaimed: false,
    commitHash,
    price: 50_000n,
    collateral: 240_000n,
    sold: 1n,
    score: 0n,
  },
  getRound: {
    start: now + 100n,
    end: now + 3_400n,
    revealWindow: 300n,
    voidDelay: 3_600n,
    settledAt: 0n,
    status: 1,
    outcomes: 0,
    benchmark: `0x${"00".repeat(32)}`,
    assets: [`0x${"e1".repeat(32)}`],
  },
  maxCopies: 3n,
  purchaseOf: 0,
  usdc,
  balanceOf: 1_000_000n,
  authorizationState: false,
};

/** A node in memory. `hashes` are the hashes of the block at the first and at the second question about it. */
function setUp({
  answers = {},
  chainId = 84_532,
  time = now,
  hashes = ["0b", "0b"],
  code = "0x",
  isBroken = false,
  delay = 0n,
}: {
  answers?: Partial<Record<keyof typeof values, unknown>>;
  chainId?: number;
  time?: bigint;
  hashes?: string[];
  code?: Hex;
  isBroken?: boolean;
  /** Seconds that pass on this computer when the node reads a contract or a code. */
  delay?: bigint;
} = {}) {
  const clock = fakeClock(now);
  const all: Record<string, unknown> = { ...values, ...answers };
  const calls: { to: string; name: string; args: unknown; block: unknown }[] = [];
  let blocks = 0;
  const request = async ({ method, params }: { method: string; params?: unknown }) => {
    if (isBroken) throw new Error("secret text of the node");
    const [first, block] = (params ?? []) as [unknown, unknown];
    if (method === "eth_chainId") return toHex(chainId);
    if (method === "eth_getCode") {
      clock.advance(delay);
      calls.push({ to: String(first), name: "code", args: [], block });
      return code;
    }
    if (method === "eth_getBlockByNumber") {
      const hash = `0x${hashes[Math.min(blocks++, hashes.length - 1)]?.repeat(32)}`;
      return { number: toHex(80_000_000), hash, timestamp: toHex(time), transactions: [] };
    }
    if (method !== "eth_call") throw new Error(`Unexpected ${method}`);
    clock.advance(delay);
    return answer(first as { to: Hex; data: Hex }, block);
  };
  function answer({ to, data }: { to: Hex; data: Hex }, block: unknown): Hex {
    if (to.toLowerCase() === baseSepolia.contracts.multicall3.address.toLowerCase()) {
      const { args } = decodeFunctionData({ abi: multicall3Abi, data });
      const list = args[0] as readonly { target: Hex; callData: Hex }[];
      const result = list.map(({ target, callData }) => ({
        success: true,
        returnData: answer({ to: target, data: callData }, block),
      }));
      return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result });
    }
    const abi: Abi = to.toLowerCase() === usdc ? usdcAbi : youKnowMarketAbis[1];
    const { functionName, args } = decodeFunctionData({ abi, data });
    calls.push({ to: to.toLowerCase(), name: functionName, args, block });
    return encodeFunctionResult({ abi, functionName, result: all[functionName] as never });
  }
  const client = createPublicClient({
    chain: baseSepolia,
    cacheTime: 0,
    transport: custom({ request }, { retryCount: 0 }),
  });
  return { reader: createChainReader({ client, clock }), calls };
}

const unavailable = { ok: false, error: { code: "chain_unavailable" } };

describe("the snapshot of a purchase", () => {
  it("holds what the contracts say", async () => {
    const { reader } = setUp();
    expect(await reader.purchaseSnapshot(question)).toEqual({
      ok: true,
      value: {
        head: {
          chainId: 84_532,
          blockNumber: 80_000_000n,
          blockHash: `0x${"0b".repeat(32)}`,
          time: now,
        },
        market,
        usdc,
        round: {
          roundId: 3n,
          start: now + 100n,
          end: now + 3_400n,
          assets: values.getRound.assets,
          isVoided: false,
        },
        entry: { entryId: 7n, roundId: 3n, seller, commitHash, price: 50_000n, copiesLeft: 2n },
        buyer,
        nonce,
        hasBought: false,
        buyerBalance: 1_000_000n,
        buyerHasCode: false,
        isNonceUsed: false,
      },
    });
  });

  it("reads everything at one block, from the pinned contracts and about this buyer", async () => {
    const { reader, calls } = setUp();
    await reader.purchaseSnapshot(question);
    expect(calls).toHaveLength(8);
    expect(new Set(calls.map(({ block }) => block))).toEqual(new Set([toHex(80_000_000)]));
    const byName = Object.fromEntries(calls.map((call) => [call.name, call]));
    const owner = expect.stringMatching(new RegExp(buyer, "i"));
    expect(byName.getEntry).toMatchObject({ to: market, args: [7n] });
    expect(byName.getRound).toMatchObject({ to: market, args: [3n] });
    expect(byName.purchaseOf).toMatchObject({ to: market, args: [7n, owner] });
    expect(byName.balanceOf).toMatchObject({ to: usdc, args: [owner] });
    expect(byName.authorizationState).toMatchObject({ to: usdc, args: [owner, nonce] });
  });

  it.each([
    { answers: { purchaseOf: 1 }, expected: { hasBought: true } },
    { answers: { purchaseOf: 2 }, expected: { hasBought: true } },
    { answers: { authorizationState: true }, expected: { isNonceUsed: true } },
    { answers: { maxCopies: 1n }, expected: { entry: { copiesLeft: 0n } } },
    {
      answers: { getRound: { ...values.getRound, status: 3 } },
      expected: { round: { isVoided: true } },
    },
    // The check compares it with the pinned token.
    { answers: { usdc: seller }, expected: { usdc: seller } },
  ])("shows $expected", async ({ answers, expected }) => {
    const { reader } = setUp({ answers });
    expect(await reader.purchaseSnapshot(question)).toMatchObject({ ok: true, value: expected });
  });

  it("sees the code of an ordinary wallet that delegates to a contract", async () => {
    const { reader } = setUp({ code: `0xef0100${"5e".repeat(20)}` });
    expect(await reader.purchaseSnapshot(question)).toMatchObject({
      ok: true,
      value: { buyerHasCode: true },
    });
  });

  it("says when nobody asked about a nonce", async () => {
    const { reader } = setUp();
    const result = await reader.purchaseSnapshot({ entry: question.entry, buyer });
    expect(result).toMatchObject({ ok: true, value: { nonce: undefined, isNonceUsed: undefined } });
  });

  it("finds no entry that the contract does not have", async () => {
    const { reader } = setUp({ answers: { getEntry: { ...values.getEntry, status: 0 } } });
    expect(await reader.purchaseSnapshot(question)).toEqual({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it.each([{ market: seller }, { chainId: 8453 }])(
    "asks nothing about a contract that is not in the list: %o",
    async (change) => {
      const { reader, calls } = setUp();
      const entry = { ...question.entry, ...change };
      expect(await reader.purchaseSnapshot({ ...question, entry })).toEqual({
        ok: false,
        error: { code: "not_found" },
      });
      expect(calls).toEqual([]);
    },
  );
});

describe("a node that cannot be believed", () => {
  it.each([
    ["is on another chain", { chainId: 8453 }],
    ["is 31 seconds behind", { time: now - 31n }],
    ["is 31 seconds ahead", { time: now + 31n }],
    ["replaced the block while we read", { hashes: ["0b", "0c"] }],
    ["does not answer", { isBroken: true }],
  ])("refuses every read when it %s", async (_, options) => {
    const reads = [
      setUp(options).reader.head(),
      setUp(options).reader.purchaseSnapshot(question),
      setUp(options).reader.hasCode(buyer),
      setUp(options).reader.usdcBalance(buyer),
      setUp(options).reader.isNonceUsed(buyer, nonce),
    ];
    expect(await Promise.all(reads)).toEqual(reads.map(() => unavailable));
  });

  it.each([now - 30n, now + 30n])("still believes a block 30 seconds away", async (time) => {
    expect(await setUp({ time }).reader.head()).toMatchObject({ ok: true, value: { time } });
  });

  it("refuses an answer that took so long that the block got old", async () => {
    expect(await setUp({ delay: 30n }).reader.hasCode(buyer)).toEqual({ ok: true, value: false });
    expect(await setUp({ delay: 31n }).reader.hasCode(buyer)).toEqual(unavailable);
    expect(await setUp({ delay: 31n }).reader.purchaseSnapshot(question)).toEqual(unavailable);
  });
});

it("answers single questions", async () => {
  const { reader } = setUp({ code: "0x60", answers: { authorizationState: true } });
  expect(await reader.usdcBalance(buyer)).toEqual({ ok: true, value: 1_000_000n });
  expect(await reader.hasCode(buyer)).toEqual({ ok: true, value: true });
  expect(await reader.isNonceUsed(buyer, nonce)).toEqual({ ok: true, value: true });
});

it.each([undefined, "", "sepolia.base.org", "http://sepolia.base.org", "file:///etc/hosts"])(
  "reads nothing when the settings have no safe address of a node: %s",
  async (rpcUrl) => {
    // A failed request gives the same answer, so only this shows that none was sent.
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network here"));
    onTestFinished(() => fetch.mockRestore());
    const reader = openChainReader({ rpcUrl, clock: fakeClock(now) });
    const reads = [
      reader.head(),
      reader.purchaseSnapshot(question),
      reader.paymentEvidence(question, "safe"),
      reader.hasCode(buyer),
      reader.usdcBalance(buyer),
      reader.isNonceUsed(buyer, nonce),
    ];
    expect(await Promise.all(reads)).toEqual(reads.map(() => unavailable));
    expect(fetch).not.toHaveBeenCalled();
  },
);
