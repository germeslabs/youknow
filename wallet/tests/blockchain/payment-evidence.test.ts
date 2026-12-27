import { deployments, youKnowMarketAbis } from "@youknow/shared";
import {
  type Abi,
  type AbiEvent,
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionResult,
  getAddress,
  type Hex,
  hexToBigInt,
  multicall3Abi,
  parseAbi,
  toHex,
  zeroAddress,
  zeroHash,
} from "viem";
import { baseSepolia } from "viem/chains";
import { describe, expect, it } from "vitest";
import { createChainReader } from "#/wallet/blockchain/chain-reader";
import { buyer, fakeClock, seller } from "../support/fakes";

const { current } = deployments;
if (!current) throw new Error("No deployment to test with");
const { market, usdc, deployBlock } = current;
const marketAbi: Abi = youKnowMarketAbis[1];
const usdcAbi = parseAbi([
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)",
  "event AuthorizationCanceled(address indexed authorizer, bytes32 indexed nonce)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

const now = 1_800_000_000n;
const latest = BigInt(deployBlock) + 1_000_000n;
const safe = latest - 60n;
const paid = BigInt(deployBlock) + 123_456n;
const nonce = `0x${"a1".repeat(32)}` as const;
const entry = { chainId: 84_532, market, id: 7n };
const question = { entry, buyer, nonce };
const commitHash = `0x${"c0".repeat(32)}` as const;
const payTx = `0x${"01".repeat(32)}` as const;
const otherTx = `0x${"02".repeat(32)}` as const;

type Log = { block: bigint; tx: Hex; index: number; address: Hex; topics: Hex[]; data: Hex };

function log(
  place: { block: bigint; tx: Hex; index: number },
  address: Hex,
  eventName: string,
  args: Record<string, unknown>,
): Log {
  const abi: Abi = address === usdc ? usdcAbi : marketAbi;
  const event = abi.find((item) => item.type === "event" && item.name === eventName) as AbiEvent;
  const plain = event.inputs.filter(({ indexed }) => !indexed);
  return {
    ...place,
    address,
    topics: encodeEventTopics({ abi, eventName, args }) as Hex[],
    data: encodeAbiParameters(
      plain,
      plain.map(({ name }) => args[name ?? ""]),
    ),
  };
}

const at = (block: bigint, tx: Hex, index: number) => ({ block, tx, index });
const used = (block = paid, tx: Hex = payTx, index = 5) =>
  log(at(block, tx, index), usdc, "AuthorizationUsed", { authorizer: buyer, nonce });
const transfer = ({ block = paid, tx = payTx as Hex, index = 6, to = market as Hex } = {}) =>
  log(at(block, tx, index), usdc, "Transfer", { from: buyer, to, value: 50_000n });
const bought = (block = paid, tx: Hex = payTx, entryId = 7n) =>
  log(at(block, tx, 4), market, "ForecastBought", {
    roundId: 3n,
    entryId,
    buyer,
    price: 50_000n,
    sold: 1n,
  });
const returned = (block: bigint, whose: Hex = nonce) =>
  log(at(block, otherTx, 9), market, "InterceptedReturned", {
    authorizer: buyer,
    nonce: whose,
    amount: 50_000n,
  });

/** A chain in memory. Each state changes in the given block, and the node keeps the limit of 200 blocks for events. */
function setUp({
  usedIn,
  accountedIn,
  boughtIn,
  logs = [],
  time = now,
  isReorganized = false,
  failsAt,
  isRecorded = true,
  delay = 0n,
}: {
  usedIn?: bigint;
  accountedIn?: bigint;
  boughtIn?: bigint;
  logs?: Log[];
  time?: bigint;
  isReorganized?: boolean;
  failsAt?: string;
  isRecorded?: boolean;
  /** Seconds that every call of a contract takes. */
  delay?: bigint;
}) {
  const clock = fakeClock(now);
  const reached = (block: bigint, change?: bigint) => change !== undefined && block >= change;
  let requests = 0;
  const answer = ({ to, data }: { to: Hex; data: Hex }, block: bigint): Hex => {
    if (to.toLowerCase() === baseSepolia.contracts.multicall3.address.toLowerCase()) {
      const { args } = decodeFunctionData({ abi: multicall3Abi, data });
      const list = args[0] as readonly { target: Hex; callData: Hex }[];
      const result = list.map(({ target, callData }) => ({
        success: true,
        returnData: answer({ to: target, data: callData }, block),
      }));
      return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result });
    }
    if (block < BigInt(deployBlock)) throw new Error("Asked before the market existed");
    const abi: Abi = to.toLowerCase() === usdc ? usdcAbi : marketAbi;
    const { functionName } = decodeFunctionData({ abi, data });
    const results: Record<string, unknown> = {
      authorizationState: reached(block, usedIn),
      accounted: reached(block, accountedIn),
      // A refund later turns 1 into 2.
      purchaseOf: reached(block, boughtIn) ? (block > (boughtIn ?? 0n) + 1_000n ? 2 : 1) : 0,
      getEntry: {
        // The node gives addresses with upper and lower case.
        seller: isRecorded ? getAddress(seller) : zeroAddress,
        roundId: isRecorded ? 3n : 0n,
        status: isRecorded ? 1 : 0,
        payoutClaimed: false,
        commitHash: isRecorded ? commitHash : zeroHash,
        price: 50_000n,
        collateral: 240_000n,
        sold: 1n,
        score: 0n,
      },
    };
    return encodeFunctionResult({ abi, functionName, result: results[functionName] as never });
  };
  const request = async ({ method, params }: { method: string; params?: unknown }) => {
    requests++;
    if (method === failsAt) throw new Error("secret text of the node");
    const [first, second] = (params ?? []) as [unknown, unknown];
    if (method === "eth_chainId") return toHex(84_532);
    if (method === "eth_getBlockByNumber") {
      const number =
        first === "latest" ? latest : first === "safe" ? safe : hexToBigInt(first as Hex);
      // The block is asked for by its number only at the end.
      const hash = isReorganized && String(first).startsWith("0x") ? "0c" : "0b";
      return {
        number: toHex(number),
        hash: `0x${hash.repeat(32)}`,
        timestamp: toHex(number === safe ? time - 120n : time),
        transactions: [],
      };
    }
    if (method === "eth_call") {
      clock.advance(delay);
      return answer(first as { to: Hex; data: Hex }, hexToBigInt(second as Hex));
    }
    if (method !== "eth_getLogs") throw new Error(`Unexpected ${method}`);
    const filter = first as { address: Hex; fromBlock: Hex; toBlock: Hex; topics: Topic[] };
    const [from, to] = [hexToBigInt(filter.fromBlock), hexToBigInt(filter.toBlock)];
    if (to - from >= 200n) throw new Error("eth_getLogs is limited to a 200 range");
    return logs
      .filter(({ block, address }) => block >= from && block <= to && address === filter.address)
      .filter(({ topics }) => filter.topics.every((wanted, i) => matches(wanted, topics[i])))
      .map(({ block, tx, index, address, topics, data }) => ({
        address,
        topics,
        data,
        blockNumber: toHex(block),
        blockHash: `0x${"0b".repeat(32)}`,
        transactionHash: tx,
        transactionIndex: "0x0",
        logIndex: toHex(index),
        removed: false,
      }));
  };
  const client = createPublicClient({
    chain: baseSepolia,
    cacheTime: 0,
    transport: custom({ request }, { retryCount: 0 }),
  });
  const reader = createChainReader({ client, clock });
  return { reader, countRequests: () => requests };
}

type Topic = Hex | Hex[] | null;
/** A nested list means "one of these", and null means "any". */
const matches = (wanted: Topic, topic: Hex | undefined): boolean =>
  wanted === null ||
  (Array.isArray(wanted)
    ? wanted.some((one) => matches(one, topic))
    : wanted.toLowerCase() === topic?.toLowerCase());

async function evidenceOf(chain: Parameters<typeof setUp>[0], tag: "latest" | "safe" = "safe") {
  const result = await setUp(chain).reader.paymentEvidence(question, tag);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const purchase = { usedIn: paid, accountedIn: paid, boughtIn: paid };

describe("a payment", () => {
  it("that bought the entry", async () => {
    const { reader, countRequests } = setUp({
      ...purchase,
      logs: [bought(), used(), transfer()],
    });
    expect(await reader.paymentEvidence(question, "latest")).toEqual({
      ok: true,
      value: {
        buyer,
        nonce,
        entry,
        usdc,
        head: {
          chainId: 84_532,
          blockNumber: latest,
          blockHash: `0x${"0b".repeat(32)}`,
          time: now,
        },
        isSafe: false,
        authorization: { state: "transferred", txHash: payTx, to: market, amount: 50_000n },
        recorded: { seller, commitHash },
        isAccounted: true,
        purchase: { state: "bought", txHash: payTx },
        returnedIn: undefined,
      },
    });
    // The node takes 25 requests a second.
    expect(countRequests()).toBeLessThan(50);
  });

  it("for an entry that a reorganization has removed", async () => {
    expect((await evidenceOf({ ...purchase, isRecorded: false })).recorded).toBeUndefined();
  });

  it("that nobody has used", async () => {
    expect(await evidenceOf({})).toMatchObject({
      head: { blockNumber: safe, time: now - 120n },
      isSafe: true,
      authorization: { state: "unused" },
      isAccounted: false,
      purchase: { state: "not_bought" },
      returnedIn: undefined,
    });
  });

  it("that is used in the latest block and not yet in the safe one", async () => {
    const chain = {
      usedIn: latest,
      accountedIn: latest,
      boughtIn: latest,
      logs: [bought(latest), used(latest), transfer({ block: latest })],
    };
    expect((await evidenceOf(chain)).authorization).toEqual({ state: "unused" });
    expect((await evidenceOf(chain, "latest")).purchase).toEqual({
      state: "bought",
      txHash: payTx,
    });
  });

  it("that its owner cancelled", async () => {
    const cancelled = log(at(paid, payTx, 5), usdc, "AuthorizationCanceled", {
      authorizer: buyer,
      nonce,
    });
    // A transfer right after it is another payment.
    expect(await evidenceOf({ usedIn: paid, logs: [cancelled, transfer()] })).toMatchObject({
      authorization: { state: "cancelled", txHash: payTx },
      isAccounted: false,
    });
  });

  it("that reached the market past its functions, and was returned later", async () => {
    const logs = [used(), transfer(), returned(paid + 5_000n)];
    expect(await evidenceOf({ usedIn: paid, logs })).toMatchObject({
      authorization: { state: "transferred" },
      isAccounted: false,
      returnedIn: undefined,
    });
    expect(await evidenceOf({ usedIn: paid, accountedIn: paid + 5_000n, logs })).toMatchObject({
      isAccounted: true,
      returnedIn: otherTx,
    });
  });

  it("that went to somebody else", async () => {
    const logs = [used(), transfer({ to: seller })];
    expect((await evidenceOf({ usedIn: paid, logs })).authorization).toMatchObject({ to: seller });
  });

  it("that expired, while another one bought the entry before or after", async () => {
    for (const block of [paid - 777n, paid + 777n]) {
      const chain = {
        usedIn: paid,
        boughtIn: block,
        logs: [used(), transfer(), bought(block, otherTx)],
      };
      expect((await evidenceOf(chain)).purchase).toEqual({ state: "bought", txHash: otherTx });
    }
    expect(await evidenceOf({ boughtIn: paid, logs: [bought(paid, otherTx)] })).toMatchObject({
      authorization: { state: "unused" },
      purchase: { state: "bought", txHash: otherTx },
    });
  });
});

describe("events that are missing or belong to something else", () => {
  it("are never replaced by a guess", async () => {
    expect(await evidenceOf(purchase)).toMatchObject({
      authorization: { state: "used_without_event" },
      isAccounted: true,
      purchase: { state: "bought_without_event" },
      returnedIn: undefined,
    });
  });

  it.each([
    ["of another transaction", transfer({ tx: otherTx })],
    ["not right after the use of the authorization", transfer({ index: 8 })],
  ])("a transfer %s is not this payment", async (_, wrong) => {
    expect((await evidenceOf({ ...purchase, logs: [used(), wrong] })).authorization).toEqual({
      state: "used_without_event",
    });
  });

  it("the purchase of another entry and the return of another payment do not count", async () => {
    const logs = [
      used(),
      transfer(),
      bought(paid, payTx, 8n),
      returned(paid, `0x${"a2".repeat(32)}`),
    ];
    expect(await evidenceOf({ ...purchase, logs })).toMatchObject({
      purchase: { state: "bought_without_event" },
      returnedIn: undefined,
    });
  });
});

it.each([
  ["the node fails to read the events", { ...purchase, failsAt: "eth_getLogs" }],
  ["the node fails to read the state", { ...purchase, failsAt: "eth_call" }],
  ["the block was replaced meanwhile", { isReorganized: true }],
  // The safe block is older than that itself, so the latest one shows whether the node is alive.
  ["the node is behind", { time: now - 31n }],
])("says nothing about the payment when %s", async (_, chain) => {
  for (const tag of ["latest", "safe"] as const)
    expect(await setUp(chain).reader.paymentEvidence(question, tag)).toEqual({
      ok: false,
      error: { code: "chain_unavailable" },
    });
});

it("is still found when the node takes longer than a block may be old", async () => {
  const chain = { ...purchase, logs: [bought(), used(), transfer()], delay: 31n };
  for (const tag of ["latest", "safe"] as const)
    expect(await evidenceOf(chain, tag)).toMatchObject({ purchase: { state: "bought" } });
});

it("asks nothing about a market that is not in the list", async () => {
  const { reader, countRequests } = setUp({});
  const wrong = { ...question, entry: { ...entry, market: seller } };
  expect(await reader.paymentEvidence(wrong, "safe")).toMatchObject({
    error: { code: "not_found" },
  });
  expect(countRequests()).toBe(0);
});
