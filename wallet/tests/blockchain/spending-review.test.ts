import { deployments, youKnowMarketAbis } from "@youknow/shared";
import {
  type Abi,
  type AbiEvent,
  createPublicClient,
  custom,
  encodeAbiParameters,
  encodeEventTopics,
  erc20Abi,
  type Hex,
  hexToBigInt,
  toHex,
} from "viem";
import { baseSepolia } from "viem/chains";
import { describe, expect, it } from "vitest";
import { ok, refuse } from "#/contracts/public";
import { createChainReader, openChainReader } from "#/wallet/blockchain/chain-reader";
import { buyer, fakeClock, seller } from "../support/fakes";

const { current } = deployments;
if (!current) throw new Error("No deployment to test with");
const { market, usdc } = current;
const marketAbi: Abi = youKnowMarketAbis[1];
const now = 1_800_000_000n;
const latest = 80_000_000n;
const safe = latest - 600n;
/** 660 seconds, as after an import. Five blocks have the same time, as on Base. */
const span = { from: now - 1_000n, until: now - 340n };
const firstBlock = latest - 5_004n;
const lastBlock = latest - 1_700n;
const tx = (digit: string) => `0x${digit.repeat(64)}` as const;

type Log = { block: bigint; tx: Hex; index: number; address: Hex; topics: Hex[]; data: Hex };
type Place = { block?: bigint; tx?: Hex; index?: number };

function log(place: Place, address: Hex, eventName: string, args: Record<string, unknown>): Log {
  const abi: Abi = address === usdc ? erc20Abi : marketAbi;
  const event = abi.find((item) => item.type === "event" && item.name === eventName) as AbiEvent;
  const plain = event.inputs.filter(({ indexed }) => !indexed);
  return {
    block: firstBlock + 50n,
    tx: tx("1"),
    index: 0,
    ...place,
    address,
    topics: encodeEventTopics({ abi, eventName, args }) as Hex[],
    data: encodeAbiParameters(
      plain,
      plain.map(({ name }) => args[name ?? ""]),
    ),
  };
}

const transfer = (
  place: Place = {},
  { from = buyer as Hex, to = market as Hex, value = 50n } = {},
) => log({ index: 6, ...place }, usdc, "Transfer", { from, to, value });
const bought = (place: Place = {}, { whose = buyer as Hex, price = 50n } = {}) =>
  log({ index: 4, ...place }, market, "ForecastBought", {
    roundId: 3n,
    entryId: 7n,
    buyer: whose,
    price,
    sold: 1n,
  });
const purchase = (place: Place = {}) => [bought(place), transfer(place)];

const matches = (wanted: Hex | Hex[] | null, topic: Hex | undefined): boolean =>
  wanted === null ||
  (Array.isArray(wanted)
    ? wanted.some((one) => matches(one, topic))
    : wanted.toLowerCase() === topic?.toLowerCase());

/** A chain in memory with five blocks a second, or with a gap. */
function setUp({
  logs = [],
  hidden = [],
  safeBlock = safe,
  gap = 0n,
}: { logs?: Log[]; hidden?: Log[]; safeBlock?: bigint; gap?: bigint } = {}) {
  let requests = 0;
  const timeOf = (block: bigint) =>
    now - (latest - block) / 5n - (block < latest - 2_500n ? gap : 0n);
  const balanceAt = (block: bigint) =>
    [...logs, ...hidden].reduce((sum, entry) => {
      if (entry.block > block || entry.address !== usdc || entry.topics.length !== 3) return sum;
      const [signature, from, to] = entry.topics;
      if (signature !== transfer().topics[0]) return sum;
      const value = hexToBigInt(entry.data);
      const own = transfer().topics[1];
      return sum + (to === own ? value : 0n) - (from === own ? value : 0n);
    }, 1_000n);
  const request = async ({ method, params }: { method: string; params?: unknown }) => {
    requests++;
    const [first, second] = (params ?? []) as [unknown, unknown];
    if (method === "eth_chainId") return toHex(84_532);
    if (method === "eth_getBlockByNumber") {
      const number =
        first === "latest" ? latest : first === "safe" ? safeBlock : hexToBigInt(first as Hex);
      return {
        number: toHex(number),
        hash: toHex(number, { size: 32 }),
        timestamp: toHex(timeOf(number)),
        transactions: [],
      };
    }
    if (method === "eth_call") return toHex(balanceAt(hexToBigInt(second as Hex)), { size: 32 });
    if (method !== "eth_getLogs") throw new Error(`Unexpected ${method}`);
    const filter = first as { address: Hex; fromBlock: Hex; toBlock: Hex; topics: Hex[] };
    const [from, to] = [hexToBigInt(filter.fromBlock), hexToBigInt(filter.toBlock)];
    if (to - from >= 200n) throw new Error("eth_getLogs is limited to a 200 range");
    return logs
      .filter(({ block, address }) => block >= from && block <= to && address === filter.address)
      .filter(({ topics }) => filter.topics.every((wanted, i) => matches(wanted, topics[i])))
      .map(({ block, tx: transactionHash, index, address, topics, data }) => ({
        address,
        topics,
        data,
        blockNumber: toHex(block),
        blockHash: toHex(block, { size: 32 }),
        transactionHash,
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
  const reader = createChainReader({ client, clock: fakeClock(now) });
  return { review: () => reader.reviewSpending(buyer, span), countRequests: () => requests };
}

describe("the payments of an address with an unknown past", () => {
  it.each<[string, Log[]]>([
    ["there are none", []],
    ["each one bought a forecast", [...purchase(), ...purchase({ tx: tx("2") })]],
    [
      "they are at both ends",
      [...purchase({ block: firstBlock }), ...purchase({ block: lastBlock })],
    ],
    [
      "others are outside of the span",
      [
        transfer({ block: firstBlock - 1n }, { to: seller }),
        transfer({ block: lastBlock + 1n }, { to: seller }),
      ],
    ],
    ["money only came in", [transfer({}, { from: seller, to: buyer })]],
    ["somebody wrote a transfer of nothing in its name", [transfer({}, { to: seller, value: 0n })]],
  ])("are clear when %s", async (_, logs) => {
    expect(await setUp({ logs }).review()).toEqual(ok("clear"));
  });

  it.each<[string, Log[]]>([
    ["went to somebody else", [transfer({}, { to: seller })]],
    ["was sent without an authorization", [transfer({}, { to: seller })]],
    ["reached the market without a purchase", [transfer()]],
    ["has another price than the purchase", [bought({}, { price: 49n }), transfer()]],
    ["belongs to the purchase of another buyer", [bought({}, { whose: seller }), transfer()]],
    ["is in another transaction than the purchase", [bought({ tx: tx("2") }), transfer()]],
    ["shares one purchase with another payment", [...purchase(), transfer({ index: 9 })]],
    ["is near the end of the span", [transfer({ block: lastBlock }, { to: seller })]],
  ])("are unexplained when one %s", async (_, logs) => {
    expect(await setUp({ logs }).review()).toEqual(ok("unexplained"));
  });

  it("are not known until a safe block covers the span", async () => {
    expect(await setUp({ safeBlock: lastBlock }).review()).toEqual(refuse("pending_verification"));
    expect(await setUp({ safeBlock: lastBlock + 1n }).review()).toEqual(ok("clear"));
  });

  it("are not known when the node leaves out an event", async () => {
    const hidden = [transfer({}, { to: seller })];
    expect(await setUp({ hidden }).review()).toEqual(refuse("chain_unavailable"));
  });

  it("are found when the blocks do not keep their pace", async () => {
    const { review } = setUp({
      gap: 100n,
      logs: [transfer({ block: latest - 2_400n }, { to: seller })],
    });
    expect(await review()).toEqual(ok("unexplained"));
  });

  it("need few requests, although the span has thousands of blocks", async () => {
    const { review, countRequests } = setUp({ logs: purchase() });
    await review();
    expect(countRequests()).toBeLessThan(80);
  });

  it("are never clear without a node", async () => {
    const reader = openChainReader({ rpcUrl: undefined, clock: fakeClock(now) });
    expect(await reader.reviewSpending(buyer, span)).toEqual(refuse("chain_unavailable"));
  });
});
