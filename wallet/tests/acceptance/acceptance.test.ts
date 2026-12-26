import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { toolContracts, type ToolName } from "#/contracts/public";
import { computer } from "../package/computer";
import { agentClients } from "./clients";
import { type Call, startModel } from "./model";
import { createOwner, markers } from "./owner";

/**
 * W19, the part without an owner: the installed candidate with the real Codex and the real Claude Code. The model is a
 * stand-in and the market is the real one, only for public reads. No account, no credential and no payment.
 * What a person has to do is in `docs/specs/wallet/acceptance.md`.
 */
// oxlint-disable-next-line node/no-process-env -- the settings of this test
const { CANDIDATE, CLIENTS, EVIDENCE } = process.env;
if (!CANDIDATE || !CLIENTS)
  throw new Error("Set CANDIDATE and CLIENTS, see vitest.acceptance.config.ts");
const files = readdirSync(CANDIDATE);
const installer = files.find((file) => /\.(deb|dmg|exe)$/.test(file));
const description = files.find((file) => /^candidate-.*\.json$/.test(file));
if (!installer || !description) throw new Error("CANDIDATE has no installer with its description");
const candidate = JSON.parse(readFileSync(join(CANDIDATE, description), "utf8")) as object;

const owner = createOwner();
const model = await startModel();
const otherModel = await startModel();
const clients = agentClients(CLIENTS, owner.work, owner.clientEnv);
const allTools = Object.keys(toolContracts).toSorted();
const readsAndSetup: ToolName[] = ["get_rules", "list_rounds", "get_round", "setup_wallet"];

const answer = z.looseObject({
  round: z.string().optional(),
  rounds: z.array(z.looseObject({ round: z.string() })).optional(),
});
/** The JSON in the answer. Codex writes the time of the call before it. */
const parse = (result = "") => answer.parse(JSON.parse(result.slice(result.indexOf("{"))));
const roundOf = (result = "") => parse(result).rounds?.[0]?.round;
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
  tools: [] as string[],
  missingTools: [] as string[],
  passed: [] as string[],
}));

beforeAll(async () => {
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

describe.each(clients)("$name", (client) => {
  it("registers the installed server once", async () => {
    await client.add(owner.launch());
    expect(await client.list()).toContain(computer.agent);
    const settings = readFileSync(join(owner.home, client.settings), "utf8");
    expect(settings.split("youknow-wallet-agent")).toHaveLength(2);
  });

  it("offers only planned tools and reads the real market", async () => {
    model.plan([
      { tool: "get_rules" },
      rounds,
      { tool: "get_round", input: (results) => ({ round: roundOf(results[1]) }) },
      setup,
    ]);
    const output = await client.session(model.url);
    const { tools, results } = model.seen();
    const seen = evidence.find((one) => one.client === client.name);
    seen?.tools.push(...tools);
    seen?.missingTools.push(...allTools.filter((tool) => !tools.includes(tool)));
    expect(tools).toEqual(expect.arrayContaining(readsAndSetup));
    expect(allTools).toEqual(expect.arrayContaining(tools));

    expect(results, output).toHaveLength(4);
    expect(parse(results[0])).toHaveProperty("limits");
    expect(parse(results[2]).round).toBe(roundOf(results[1]));
    expect(parse(results[3])).toEqual({ state: "unconfigured" });
  });

  it("goes on reading in the same session when the app dies, and finds it again after a restart", async () => {
    model.plan([
      setup,
      { ...rounds, before: owner.killApp },
      setup,
      { ...setup, before: owner.startApp },
    ]);
    const output = await client.session(model.url);
    const results = model.seen().results.map((result) => parse(result));
    expect(results, output).toHaveLength(4);
    expect(results[0]).toEqual({ state: "unconfigured" });
    expect(results[1]?.rounds).not.toHaveLength(0);
    expect(results[2]).toMatchObject({ error: { code: "service_unavailable" } });
    expect(results[3]).toEqual({ state: "unconfigured" });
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
});

it("both clients use the wallet at the same time", async () => {
  model.plan([setup, rounds, setup]);
  otherModel.plan([setup, rounds, setup]);
  const [first, second] = clients;
  await Promise.all([first?.session(model.url), second?.session(otherModel.url)]);
  for (const { results } of [model.seen(), otherModel.seen()]) {
    expect(results).toHaveLength(3);
    expect(parse(results[0])).toEqual({ state: "unconfigured" });
    expect(parse(results[1]).rounds).not.toHaveLength(0);
    expect(parse(results[2])).toEqual({ state: "unconfigured" });
  }
});

it("no model and no file of the wallet or a client got a credential of the owner", () => {
  const sent = [...model.sent, ...otherModel.sent].join("\n");
  expect(sent).toContain("mcp__youknow");
  for (const marker of Object.values(markers)) expect(sent).not.toContain(marker);
  expect(owner.leaks()).toEqual([]);
});

it("after the removal of the app a client still works, and its entry can be removed", async () => {
  await owner.killApp();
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
