import { expect, it, vi } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import { checkDeployments } from "./check-deployments";

const logger = createLogger({ stream: { write: () => {} } });
const deployment = {
  chainId: 84532,
  market: "0x00000000000000000000000000000000000000aa",
  deployBlock: 1,
  usdc: "0x00000000000000000000000000000000000000bb",
  priceSource: "0x00000000000000000000000000000000000000cc",
} as const;
const node = () => ({
  getChainId: vi.fn(async () => 84532),
  getCode: vi.fn(async (): Promise<`0x${string}` | undefined> => "0x60"),
});
const check = (
  client: ReturnType<typeof node>,
  deployments = [deployment],
  stop = new AbortController(),
) => checkDeployments({ client, logger, deployments, pauseMs: 1 }, stop.signal);

it("asks the node nothing while there are no deployments", async () => {
  const client = node();
  await check(client, []);
  expect(client.getChainId).not.toHaveBeenCalled();
});

it("refuses a node of another chain", async () => {
  const client = node();
  client.getChainId.mockResolvedValue(8453);
  await expect(check(client)).rejects.toThrow("serves chain 8453");
});

it("refuses a market address without a contract", async () => {
  const client = node();
  client.getCode.mockResolvedValue(undefined);
  await expect(check(client)).rejects.toThrow("no contract at the market address");
});

it("waits for a node that does not answer", async () => {
  const client = node();
  client.getChainId
    .mockRejectedValueOnce(new Error("timeout"))
    .mockRejectedValueOnce(new Error("timeout"));
  await check(client);
  expect(client.getChainId).toHaveBeenCalledTimes(3);
});

it("can be stopped while it waits", async () => {
  const client = node();
  client.getChainId.mockRejectedValue(new Error("timeout"));
  const stop = new AbortController();
  const checking = check(client, [deployment], stop);
  await vi.waitFor(() => expect(client.getChainId).toHaveBeenCalled());
  stop.abort();
  await checking;
});
