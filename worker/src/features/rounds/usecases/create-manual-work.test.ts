import { type Deployment, hashForecast } from "@youknow/shared";
import { type Hex, zeroHash } from "viem";
import { beforeEach, expect, it } from "vitest";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import type { PriceEvidence } from "../ports/price-evidence";
import { createManualWork } from "./create-manual-work";

const deployment: Deployment = {
  chainId: 84532,
  market: `0x${"a".repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: `0x${"b".repeat(40)}`,
  priceSource: `0x${"c".repeat(40)}`,
};
const alice: Hex = `0x${"1".repeat(40)}`;
const bob: Hex = `0x${"2".repeat(40)}`;
const forecast = {
  roundId: 1n,
  seller: alice,
  probs: [6_200],
  salt: `0x${"5a".repeat(32)}` as Hex,
};
const [END, SETTLED] = [4_300, 5_000];

let time: number;
let round: Round;
let entry: Entry;
let stored: Hex[] | undefined;
let evidence: PriceEvidence;

beforeEach(() => {
  time = SETTLED;
  round = {
    id: 1n,
    start: 1_000n,
    end: BigInt(END),
    revealWindow: 3_600n,
    voidDelay: 21_600n,
    settledAt: BigInt(SETTLED),
    status: 2,
    benchmark: zeroHash,
    assets: [`0x${"e".repeat(64)}`],
  };
  entry = {
    id: 7n,
    roundId: 1n,
    seller: alice,
    status: 1,
    payoutClaimed: false,
    commitHash: hashForecast(forecast),
    sold: 1n,
  };
  stored = undefined;
  evidence = { kind: "found", data: ["0x02"] };
});

const work = () =>
  createManualWork({
    reader: {
      latestBlock: async () => ({ number: 9n, time: BigInt(time) }),
      roundCount: async () => 1n,
      rounds: async () => [round],
      entryCount: async () => 7n,
      entries: async () => [entry],
    },
    loadPrices: () => stored,
    findEvidence: async () => evidence,
    settlementFee: async () => 40n,
    forecasts: { find: () => forecast },
  });

it("settles an ended round with stored prices, or with prices from Hermes", async () => {
  round.status = 1;
  const fresh = await work().settle(deployment, 1n);
  expect(fresh).toMatchObject({ blockNumber: 9n, action: { call: { value: 40n } } });
  stored = ["0x01"];
  const known = await work().settle(deployment, 1n);
  expect(known.action.call.data).not.toBe(fresh.action.call.data);
});

it("says why a round cannot be settled", async () => {
  const settle = () => work().settle(deployment, 1n);
  await expect(settle()).rejects.toThrow("already settled");
  round.status = 3;
  await expect(settle()).rejects.toThrow("voided");
  round.status = 0;
  await expect(settle()).rejects.toThrow("no such round");
  round.status = 1;
  evidence = { kind: "none" };
  await expect(settle()).rejects.toThrow("No start price of the round: Hermes says");
  time = END - 1;
  await expect(settle()).rejects.toThrow("The round ends at 1970-01-01T01:11:40");
});

it("reveals the forecast of the entry", async () => {
  const { action } = await work().reveal(deployment, 7n);
  expect(action.key).toBe(`reveal:${deployment.market}:7`);
  expect(action.call.data).toContain(forecast.salt.slice(2));
});

it.each([
  ["the round is open", () => void (round.status = 1), "is not settled"],
  ["the round is voided", () => void (round.status = 3), "is not settled"],
  ["the window is over", () => void (time = SETTLED + 3_600), "time to reveal ended"],
  ["the entry has a score", () => void (entry.status = 2), "already has a score"],
  ["the entry does not exist", () => void (entry.status = 0), "no such entry"],
  ["the hash was copied by another seller", () => void (entry.seller = bob), "no matching"],
  ["the hash was copied to another round", () => void (entry.roundId = 2n), "no matching"],
  ["the length is wrong", () => void (round.assets = []), "wrong number of assets"],
])("reveals nothing when %s, and does not show the forecast", async (_, change, message) => {
  change();
  const error = await work()
    .reveal(deployment, 7n)
    .catch((reason: unknown) => String(reason));
  expect(error).toContain(message);
  expect(error).not.toContain("6200");
  expect(error).not.toContain(forecast.salt.slice(2));
});
