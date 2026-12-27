import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { errorTexts, ok, refuse, type ToolOutput } from "#/contracts/public";
import type { WalletService } from "#/contracts/service";
import { createServiceLink } from "#/ipc/transport";
import { createServer } from "#/server/create-server";
import { serveAgent } from "#/wallet/service/serve-agent";
import { connectionPair } from "#test/connection";
import { buyer, fakeBind, fakeWalletService, market, marker, profileKey } from "#test/fakes";

/** The tools that the desktop service answers, from the MCP client of an agent to the service and back. */
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const { installationId, profileId } = profileKey;
const noMarket = async () => refuse("market_unavailable");

async function connect(service: Partial<WalletService> | "not running") {
  const link = createServiceLink({ installationId, profileId }, async () => {
    if (service === "not running") return undefined;
    const [agentEnd, serviceEnd] = connectionPair();
    serveAgent(serviceEnd, { bind: fakeBind(), service: fakeWalletService(service) });
    return agentEnd;
  });
  const server = createServer(
    { get_rules: noMarket, list_rounds: noMarket, get_round: noMarket },
    link,
  );
  const client = new Client({ name: "test", version: "1" });
  const [clientEnd, serverEnd] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverEnd), client.connect(clientEnd)]);
  cleanups.push(
    () => link.close(),
    () => client.close(),
  );
  return client;
}

const getWallet = (client: Client, input: Record<string, unknown> = {}) =>
  client.callTool({ name: "get_wallet", arguments: input });
const refusal = (code: keyof typeof errorTexts) => ({
  isError: true,
  content: [{ type: "text", text: JSON.stringify({ error: { code, message: errorTexts[code] } }) }],
});

const connected: ToolOutput<"get_wallet"> = {
  state: "ready",
  chainId: 84_532,
  address: buyer,
  balance: "1000000",
  canBuy: true,
  maxPrice: "1000000",
  markets: [market],
  checks: { address: true, policy: true, signature: true },
};

it("offers the wallet tools and names no tool that is missing", async () => {
  const client = await connect({});
  const { tools } = await client.listTools();
  const names = tools.map(({ name }) => name);
  expect(names).toEqual([
    "get_rules",
    "list_rounds",
    "get_round",
    "setup_wallet",
    "get_wallet",
    "buy_forecast",
    "get_purchase_status",
    "open_forecast",
  ]);

  const instructions = client.getInstructions() ?? "";
  // Codex is only sure to use this many.
  expect(instructions.length).toBeLessThanOrEqual(512);
  const texts = `${instructions} ${JSON.stringify(tools)}`;
  const named = texts.match(/\b(?:get|list|prepare|setup|buy|open|sign)_[a-z_]+/g) ?? [];
  expect(new Set(named)).toEqual(new Set(names));
});

describe("get_wallet", () => {
  it("only reads and takes no arguments", async () => {
    const get_wallet = vi.fn<WalletService["get_wallet"]>(async () => ok(connected));
    const client = await connect({ get_wallet });
    const tool = (await client.listTools()).tools.find(({ name }) => name === "get_wallet");
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(tool?.inputSchema).toMatchObject({ additionalProperties: false });

    for (const input of [{ address: buyer }, { profileId: "other" }, { path: "/tmp/key.json" }]) {
      const answer = await getWallet(client, input).catch(() => ({ isError: true }));
      expect(answer.isError, JSON.stringify(input)).toBe(true);
    }
    expect(get_wallet).not.toHaveBeenCalled();
  });

  it("passes on what the service says about the wallet of this profile", async () => {
    const get_wallet = vi.fn<WalletService["get_wallet"]>(async () => ok(connected));
    const result = await getWallet(await connect({ get_wallet }));
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(connected);
    expect(result.content).toEqual([{ type: "text", text: JSON.stringify(connected) }]);
    expect(get_wallet.mock.calls[0]?.[0].profile).toEqual(profileKey);
  });

  it("keeps an unknown balance apart from an empty wallet", async () => {
    const unread = { ...connected, state: "blocked", balance: null, canBuy: false } as const;
    const client = await connect({ get_wallet: async () => ok(unread) });
    expect((await getWallet(client)).structuredContent).toMatchObject({ balance: null });

    const empty = await connect({ get_wallet: async () => ok({ ...connected, balance: "0" }) });
    expect((await getWallet(empty)).structuredContent).toMatchObject({ balance: "0" });
  });

  it("answers before a wallet is connected", async () => {
    const unconfigured: ToolOutput<"get_wallet"> = {
      state: "unconfigured",
      chainId: 84_532,
      address: null,
      balance: null,
      canBuy: false,
      maxPrice: null,
      markets: [],
      checks: { address: false, policy: false, signature: false },
    };
    const client = await connect({ get_wallet: async () => ok(unconfigured) });
    expect((await getWallet(client)).structuredContent).toEqual(unconfigured);
  });

  it("refuses in our own words", async () => {
    const locked = await connect({ get_wallet: async () => refuse("wallet_locked") });
    expect(await getWallet(locked)).toMatchObject(refusal("wallet_locked"));
    expect(await getWallet(await connect("not running"))).toMatchObject(
      refusal("service_unavailable"),
    );
  });

  it("shows nothing of an answer with a field that does not belong there", async () => {
    const leaking = { ...connected, keySecret: marker.keySecret };
    const client = await connect({ get_wallet: async () => ok(leaking) });
    const result = await getWallet(client);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("MARKER");
  });
});
