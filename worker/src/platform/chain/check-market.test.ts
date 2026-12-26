import { ContractFunctionZeroDataError } from "viem";
import { expect, it, vi } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import { checkMarket } from "./check-market";

const logger = createLogger({ stream: { write: () => {} } });
const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const market = {
  chainId: 84532,
  market: address("a"),
  abi: 1,
  deployBlock: 1,
  usdc: address("b"),
  priceSource: address("c"),
} as const;
const wallets = { organizer: address("D"), relayer: address("E") };
const onChain: Record<string, string> = {
  usdc: address("B"),
  priceSource: address("C"),
  organizer: address("d"),
  relayer: address("e"),
};

const node = (answers = onChain) =>
  vi.fn(async ({ functionName }: { functionName: string }) => answers[functionName]);
const check = (readContract: ReturnType<typeof node>, given?: typeof wallets, stop?: AbortSignal) =>
  checkMarket(
    {
      client: { readContract: readContract as never },
      logger,
      market,
      ...(given ? { wallets: given } : {}),
      pauseMs: 1,
    },
    stop ?? new AbortController().signal,
  );

it("accepts a market that matches, whatever the case of the letters", async () => {
  await expect(check(node(), wallets)).resolves.toBeUndefined();
});

it("does not ask about the wallets when the worker has no keys", async () => {
  const read = node();
  await check(read);
  expect(read.mock.calls.map(([call]) => call.functionName)).toEqual(["usdc", "priceSource"]);
});

it("names both wallets when the keys are in each other's place", async () => {
  const swapped = { organizer: wallets.relayer, relayer: wallets.organizer };
  await expect(check(node(), swapped)).rejects.toThrow(/organizer\(\) is .*relayer\(\) is /);
});

it.each(["usdc", "priceSource"])("refuses a market with another %s", async (name) => {
  const read = node({ ...onChain, [name]: address("f") });
  await expect(check(read, wallets)).rejects.toThrow(`${name}() is ${address("f")}`);
});

it("refuses a contract that is not a market instead of asking forever", async () => {
  const read = node();
  read.mockRejectedValue(new ContractFunctionZeroDataError({ functionName: "usdc" }));
  await expect(check(read)).rejects.toThrow("is not a market");
});

it("waits for a node that does not answer, and can be stopped", async () => {
  const read = node();
  read.mockRejectedValueOnce(new Error("timeout"));
  await check(read);
  expect(read).toHaveBeenCalledTimes(4);

  const stop = new AbortController();
  read.mockRejectedValue(new Error("timeout"));
  const checking = check(read, wallets, stop.signal);
  stop.abort();
  await expect(checking).resolves.toBeUndefined();
});
