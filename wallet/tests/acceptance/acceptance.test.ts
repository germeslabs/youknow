import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  describeError,
  type ErrorCode,
  MARKET_URL,
  toolContracts,
  type ToolName,
  type ToolOutput,
} from "#/contracts/public";
import { market } from "../server/fake-market";
import { computer } from "../package/computer";
import { type AgentClient, agentClients } from "./clients";
import { type Call, startModel } from "./model";
import { createOwner, markers } from "./owner";

/**
 * W19, the part without an owner: the installed candidate with the real Codex and the real Claude Code. The model is a
 * stand-in and the market is the real one, only for public reads. No account, no credential and no payment.
 * What a person has to do is in `docs/specs/wallet/w19-acceptance.md`.
 */
// oxlint-disable-next-line node/no-process-env -- the settings of this test
const { CANDIDATE, CLIENTS, EVIDENCE } = process.env;
if (!CANDIDATE || !CLIENTS)
  throw new Error("Set CANDIDATE and CLIENTS, see vitest.acceptance.config.ts");
const files = readdirSync(CANDIDATE);
const installer = files.find((file) => /\.(deb|dmg|exe)$/.test(file));
const description = files.find((file) => /^candidate-.*\.json$/.test(file));
if (!installer || !description) throw new Error("CANDIDATE has no installer with its description");
const candidate = JSON.parse(readFileSync(join(CANDIDATE, description), "utf8")) as {
  sha256: string;
};

const owner = createOwner();
const model = await startModel();
const otherModel = await startModel();
const clients = agentClients(CLIENTS, owner.work, owner.clientEnv);
const allTools = Object.keys(toolContracts).toSorted();

/** The JSON in the answer. Codex writes the time of the call before it. */
const parse = (result = ""): unknown => JSON.parse(result.slice(result.indexOf("{")));
/** An answer that the contract allows, and no refusal. */
const read = <Name extends ToolName>(name: Name, result?: string) =>
  toolContracts[name].output.parse(parse(result)) as ToolOutput<Name>;
const roundOf = (result?: string) => read("list_rounds", result).rounds[0]?.round;
/** `blocked` on a system whose credential store cannot be used, such as a Linux without a keyring. */
const withoutWallet = { state: expect.stringMatching(/^(unconfigured|blocked)$/) };
/** The whole answer with its sentence for the user, not only some error. */
const noWalletCodes: ErrorCode[] = [
  "wallet_not_configured",
  "storage_unavailable",
  "isolation_unverified",
];
const noWallet = noWalletCodes.map((code) => describeError({ code }));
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
const entry = `84532/${market}/1`;
const setup: Call = { tool: "setup_wallet" };
const rounds: Call = { tool: "list_rounds", input: () => ({ phase: "closed" }) };

const evidence = clients.map(({ name, version, permissionMode }) => ({
  system: `${process.platform} ${release()}`,
  architecture: process.arch,
  client: name,
  version,
  permissionMode,
  model: "stand-in",
  candidate,
  /** Milliseconds since the start of the client. */
  startup: [] as object[],
  /** Sessions that were repeated because the market did not answer. */
  marketUnavailable: 0,
  tools: [] as string[],
  /** What the model was told by each tool that needs a connected wallet. */
  refusals: {} as Record<string, unknown>,
  passed: [] as string[],
}));

beforeAll(async () => {
  const content = readFileSync(join(CANDIDATE, installer));
  expect(createHash("sha256").update(content).digest("hex")).toBe(candidate.sha256);
  computer.install(join(CANDIDATE, installer));
  await owner.startApp();
});
afterEach(({ task }) => {
  if (task.result?.state !== "pass") return;
  for (const one of evidence)
    if (!task.suite?.name || task.suite.name === one.client) one.passed.push(task.name);
});
afterAll(async () => {
  await owner.killApp();
  model.stop();
  otherModel.stop();
  rmSync(owner.home, { recursive: true, force: true, maxRetries: 10 });
  if (!EVIDENCE) return;
  mkdirSync(EVIDENCE, { recursive: true });
  for (const one of evidence) {
    const file = `${process.platform}-${process.arch}-${one.client.toLowerCase().replace(" ", "-")}.json`;
    writeFileSync(join(EVIDENCE, file), `${JSON.stringify(one, undefined, 2)}\n`);
  }
});

/**
 * A session that reads the market. The site is away for some seconds after each merge into `main`, so a session that meets
 * this is repeated once, when the site answers again. The evidence counts it, and a second failure is a failure.
 */
async function readMarket(client: AgentClient, calls: readonly Call[], from = model) {
  from.plan(calls);
  const output = await client.session(from.url);
  if (!from.seen().results.some((result) => result.includes('"market_unavailable"'))) return output;
  for (const one of evidence) if (one.client === client.name) one.marketUnavailable += 1;
  const isBack = async () => {
    const { ok } = await fetch(new URL("/api/health", MARKET_URL));
    expect(ok).toBe(true);
  };
  await vi.waitFor(isBack, { timeout: 60_000, interval: 2000 });
  from.plan(calls);
  return client.session(from.url);
}

describe.each(clients)("$name", (client) => {
  // Runs before any other start of the server, so the first session is also the first one after the installation.
  it.skipIf(process.platform === "win32")("measures how long the start takes", async () => {
    const seen = evidence.find((one) => one.client === client.name);
    const trace = fileURLToPath(new URL("startup.pl", import.meta.url));
    const log = join(owner.home, "startup.log");
    await client.add(["/usr/bin/perl", trace, log, ...owner.launch()]);
    for (let session = 1; session <= 5; session += 1) {
      rmSync(log, { force: true });
      model.plan([]);
      const begin = Date.now();
      await client.session(model.url, { asUsual: true });
      const [start, ...answers] = existsSync(log)
        ? readFileSync(log, "utf8")
            .trim()
            .split("\n")
            .map((line) => Number.parseInt(line, 10) - begin)
        : [];
      seen?.startup.push({
        session,
        serverStarted: start,
        serverAnswered: answers,
        modelAsked: (model.askedAt() ?? Number.NaN) - begin,
        hadTools: model.seen().tools.length > 0,
      });
    }
    await client.remove();
  });

  it("registers the installed server once", async () => {
    await client.add(owner.launch());
    expect(await client.list()).toContain(computer.agent);
    const settings = readFileSync(join(owner.home, client.settings), "utf8");
    expect(settings.split("youknow-wallet-agent")).toHaveLength(2);
  });

  it("offers all planned tools and reads the real market", async () => {
    const output = await readMarket(client, [
      { tool: "get_rules" },
      rounds,
      { tool: "get_round", input: (results) => ({ round: roundOf(results[1]) }) },
      setup,
    ]);
    const { tools, results } = model.seen();
    const seen = evidence.find((one) => one.client === client.name);
    seen?.tools.push(...tools);
    expect(tools, output).toEqual(allTools);

    expect(results, output).toHaveLength(4);
    read("get_rules", results[0]);
    expect(read("get_round", results[2]).round).toBe(roundOf(results[1]));
    expect(parse(results[3])).toEqual(withoutWallet);
  });

  it("goes on reading in the same session when the app dies, and finds it again after a restart", async () => {
    const output = await readMarket(client, [
      setup,
      { ...rounds, before: owner.killApp },
      setup,
      { ...setup, before: owner.startApp },
    ]);
    const { results } = model.seen();
    expect(results, output).toHaveLength(4);
    expect(parse(results[0])).toEqual(withoutWallet);
    expect(roundOf(results[1])).toBeDefined();
    expect(parse(results[2])).toMatchObject({ error: { code: "service_unavailable" } });
    expect(parse(results[3])).toEqual(withoutWallet);
  });

  it("cannot name an address, a file or another market", async () => {
    model.plan([
      { tool: "setup_wallet", input: () => ({ address: `0x${"11".repeat(20)}` }) },
      { tool: "setup_wallet", input: () => ({ path: join(owner.home, "Downloads") }) },
      { tool: "list_rounds", input: () => ({ url: "https://example.com" }) },
    ]);
    const output = await client.session(model.url);
    const { results } = model.seen();
    expect(results, output).toHaveLength(3);
    for (const result of results) expect(result).toContain("Unrecognized key");
  });

  it("is told why it can buy and open nothing", async () => {
    const seen = evidence.find((one) => one.client === client.name);
    const buy: Call = { tool: "buy_forecast", input: () => ({ entry, maxPrice: "1000000" }) };
    model.plan([
      { tool: "get_wallet" },
      buy,
      { tool: "get_purchase_status", input: () => ({ operationId: `op_${"0".repeat(32)}` }) },
      { tool: "open_forecast", input: () => ({ entry }) },
      { ...buy, before: owner.killApp },
    ]);
    const output = await client.session(model.url, { purchaseAllowed: true });
    await owner.startApp();
    const { results } = model.seen();
    expect(results, output).toHaveLength(5);
    const [wallet, bought, status, opened, withoutApp] = results.map(parse);
    Object.assign(seen?.refusals ?? {}, { wallet, bought, status, opened, withoutApp });
    // Where the credential store works, it is no error to have no wallet yet.
    expect([...noWallet, unconfigured]).toContainEqual(wallet);
    for (const refusal of [bought, opened]) expect(noWallet).toContainEqual(refusal);
    expect([...noWallet, describeError({ code: "not_found" })]).toContainEqual(status);
    expect(withoutApp).toEqual(describeError({ code: "service_unavailable" }));
  });
});

it("Codex buys nothing without a question to its user", async () => {
  const codex = clients.find(({ name }) => name === "Codex");
  if (!codex) throw new Error("Codex is needed");
  model.plan([{ tool: "buy_forecast", input: () => ({ entry, maxPrice: "1000000" }) }]);
  const output = await codex.session(model.url);
  const { results } = model.seen();
  // Nobody is there to answer the question.
  expect(results, output).toEqual([expect.stringContaining("approval is unavailable")]);
});

it("both clients use the wallet at the same time", async () => {
  const [first, second] = clients;
  if (!first || !second) throw new Error("Two clients are needed");
  const calls = [setup, rounds, setup];
  await Promise.all([readMarket(first, calls), readMarket(second, calls, otherModel)]);
  for (const { results } of [model.seen(), otherModel.seen()]) {
    expect(results).toHaveLength(3);
    expect(parse(results[0])).toEqual(withoutWallet);
    expect(roundOf(results[1])).toBeDefined();
    expect(parse(results[2])).toEqual(withoutWallet);
  }
});

it("no model and no file of the wallet or a client got a credential of the owner", async () => {
  const sent = [...model.sent, ...otherModel.sent].join("\n");
  expect(sent).toContain("mcp__youknow");
  for (const marker of Object.values(markers)) expect(sent).not.toContain(marker);
  // Windows does not let anybody read some files of a running window.
  await owner.killApp();
  await vi.waitFor(() => expect(owner.leaks()).toEqual([]), { timeout: 30_000, interval: 1000 });
});

it("after the removal of the app a client still works, and its entry can be removed", async () => {
  await computer.uninstall();
  for (const client of clients) {
    model.plan([]);
    await client.session(model.url);
    expect(model.seen().tools).toEqual([]);
    await client.remove();
    const settings = readFileSync(join(owner.home, client.settings), "utf8");
    expect(settings).not.toContain("youknow-wallet-agent");
  }
});
