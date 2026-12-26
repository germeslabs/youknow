import { expect, it, vi } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import { checkDeployments, createDeploymentSearch } from "./check-deployments";

const logger = createLogger({ stream: { write: () => {} } });
const deployment = {
  chainId: 84532,
  market: "0x00000000000000000000000000000000000000aa",
  abi: 1,
  deployBlock: 1,
  usdc: "0x00000000000000000000000000000000000000bb",
  priceSource: "0x00000000000000000000000000000000000000cc",
} as const;
const node = () => ({
  getChainId: vi.fn(async () => 84532),
  getCode: vi.fn(async (): Promise<`0x${string}` | undefined> => "0x60"),
});
const old = { ...deployment, market: "0x00000000000000000000000000000000000000dd" } as const;
const check = (client: ReturnType<typeof node>, all = [deployment], stop = new AbortController()) =>
  checkDeployments(
    { client, logger, deployments: { current: all[0], all }, pauseMs: 1 },
    stop.signal,
  );

it("asks the node nothing while there are no deployments", async () => {
  const client = node();
  expect(await check(client, [])).toEqual([]);
  expect(client.getChainId).not.toHaveBeenCalled();
});

it("refuses a node of another chain", async () => {
  const client = node();
  client.getChainId.mockResolvedValue(8453);
  client.getCode.mockRejectedValue(new Error("refused"));
  await expect(check(client)).rejects.toThrow("serves chain 8453");
});

it("refuses a current deployment without a contract", async () => {
  const client = node();
  client.getCode.mockResolvedValue(undefined);
  await expect(check(client)).rejects.toThrow("no contract at the market address");
});

it("refuses a current deployment without a contract also when it is not the first in the list", async () => {
  const client = node();
  client.getCode.mockResolvedValueOnce("0x60").mockResolvedValueOnce(undefined);
  const deployments = { current: deployment, all: [old, deployment] };
  await expect(
    checkDeployments({ client, logger, deployments }, new AbortController().signal),
  ).rejects.toThrow(deployment.market);
});

it("leaves out any other deployment without a contract, and says so", async () => {
  const lines: string[] = [];
  const client = node();
  client.getCode.mockResolvedValueOnce(undefined).mockResolvedValueOnce("0x60");
  const usable = await checkDeployments(
    {
      client,
      logger: createLogger({ stream: { write: (line: string) => void lines.push(line) } }),
      deployments: { current: deployment, all: [old, deployment] },
    },
    new AbortController().signal,
  );
  expect(usable).toEqual([deployment]);
  expect(lines.join()).toContain(old.market);
});

it("adds a missing deployment once while the node keeps failing about another one", async () => {
  const client = { getCode: vi.fn() };
  const failing = { ...deployment, market: "0x00000000000000000000000000000000000000ee" } as const;
  client.getCode.mockImplementation(async ({ address }) => {
    if (address === failing.market) throw new Error("timeout");
    return "0x60";
  });
  const found = [deployment];
  const all = [failing, old, deployment];
  const search = createDeploymentSearch({ client, logger, all, found });
  await expect(search()).rejects.toThrow("could not be looked up");
  await expect(search()).rejects.toThrow("could not be looked up");
  expect(found).toEqual([deployment, old]);
});

it("adds a missing deployment as soon as the node shows its contract", async () => {
  const client = node();
  const found = [deployment];
  const search = createDeploymentSearch({ client, logger, all: [old, deployment], found });
  client.getCode.mockResolvedValueOnce(undefined);
  await search();
  expect(found).toEqual([deployment]);

  client.getCode.mockRejectedValueOnce(new Error("timeout"));
  await expect(search()).rejects.toThrow("could not be looked up");
  await search();
  await search();
  expect(found).toEqual([deployment, old]);
  expect(client.getCode).toHaveBeenCalledTimes(3);
});

it("waits for a node that does not answer", async () => {
  const client = node();
  client.getChainId
    .mockRejectedValueOnce(new Error("timeout"))
    .mockRejectedValueOnce(new Error("timeout"));
  expect(await check(client)).toEqual([deployment]);
  expect(client.getChainId).toHaveBeenCalledTimes(3);
});

it("can be stopped while it waits", async () => {
  const client = node();
  client.getChainId.mockRejectedValue(new Error("timeout"));
  const stop = new AbortController();
  const checking = check(client, [deployment], stop);
  await vi.waitFor(() => expect(client.getChainId).toHaveBeenCalled());
  stop.abort();
  expect(await checking).toEqual([]);
});
