import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { computer } from "../package/computer";
import { desktop } from "./desktop";
import { closeWindow, createOwner, openKeyring } from "./owner";

/**
 * The installed app as its owner uses it: every step reads and presses the real window. The steps build on each other. No
 * key, no account and no payment. The market is the real one, only for a public read.
 */
// oxlint-disable-next-line node/no-process-env -- the settings of this test
const { CANDIDATE, CLIENTS, EVIDENCE } = process.env;
if (!CANDIDATE || !CLIENTS) throw new Error("The test needs CANDIDATE and CLIENTS");
const [installer, ...more] = readdirSync(CANDIDATE).filter((file) => /\.(deb|dmg|exe)$/.test(file));
if (!installer || more.length > 0) throw new Error("CANDIDATE has to hold one installer");

const owner = createOwner(CLIENTS);
let keyring: ChildProcess[] = [];
let app: ChildProcess;
const startApp = () =>
  spawn(computer.app, { env: owner.env, stdio: ["ignore", "ignore", "inherit"] });
const isRunning = () => app.exitCode === null && app.signalCode === null;

const texts = () => desktop.texts(app.pid ?? 0);
const press = (name: string) => desktop.press(app.pid ?? 0, name);
const slowly = { timeout: 60_000, interval: 500 };
const untilShown = (text: string) =>
  vi.waitFor(async () => expect(await texts()).toContain(text), slowly);
const untilClosed = () =>
  vi.waitFor(async () => expect(await texts()).not.toContain("Agents"), slowly);
async function screenshot(step: string) {
  if (!EVIDENCE) return;
  mkdirSync(EVIDENCE, { recursive: true });
  // The page can be read a moment before it is painted.
  await pause(1000);
  await desktop.screenshot(join(EVIDENCE, `${step}-${process.platform}.png`));
}

type Entry = { command: string; args: string[] };
/** What each client itself reads from its settings. */
const entries = {
  codex: async () => {
    const shown = await owner.run("codex", "mcp", "get", "youknow", "--json");
    return (JSON.parse(shown) as { transport: Entry }).transport;
  },
  claude: () => {
    const settings = JSON.parse(readFileSync(owner.settings.claude, "utf8")) as {
      mcpServers: { youknow: Entry };
    };
    return Promise.resolve(settings.mcpServers.youknow);
  },
};
const agents: Client[] = [];
/** Starts the server exactly as the settings of the client say. */
async function startAgent(entry: Entry): Promise<Client> {
  const client = new Client({ name: "test", version: "1" });
  const { command, args } = entry;
  await client.connect(
    new StdioClientTransport({ command, args, env: owner.env, stderr: "ignore" }),
  );
  agents.push(client);
  return client;
}
const call = (client: Client, name: string) => client.callTool({ name, arguments: {} });

beforeAll(async () => {
  computer.install(join(CANDIDATE, installer));
  keyring = await openKeyring(owner.home);
  app = startApp();
});
afterEach(async ({ task }) => {
  for (const agent of agents.splice(0)) await agent.close();
  if (task.result?.state === "fail") await screenshot(`failed-${task.name.replace(/\W+/g, "-")}`);
});
afterAll(async () => {
  if (isRunning()) {
    const ended = once(app, "exit");
    app.kill("SIGKILL");
    await ended;
  }
  for (const child of keyring) child.kill();
  rmSync(owner.home, { recursive: true, force: true, maxRetries: 10 });
});

/**
 * What the page shows before a wallet is connected. `blocked` is a computer without a credential store for this app: Linux
 * without a keyring, and macOS as long as the app is not signed by a team.
 */
const pages = {
  unconfigured: ["Connect your Coinbase wallet", "Choose files…", "test USDC on Base Sepolia"],
  blocked: ["Purchases are off", "The credential store of this computer cannot be used."],
};
let state: keyof typeof pages;

it("opens with the page that connects a wallet, or says why there is none", async () => {
  await vi.waitFor(async () => {
    const page = await texts();
    const mayBeBlocked =
      process.platform === "darwin" || (process.platform === "linux" && keyring.length === 0);
    const isBlocked = mayBeBlocked && page.includes(pages.blocked[0] ?? "");
    state = isBlocked ? "blocked" : "unconfigured";
    for (const text of ["Wallet", "Agents", "Settings", ...pages[state]])
      expect(page).toContain(text);
  }, slowly);
  await screenshot(`1-${state}`);
});

it("takes no key: the button for the files refuses before a file dialog opens", async ({
  skip,
}) => {
  if (state === "blocked") {
    expect(await texts()).not.toContain("Choose files…");
    skip("Without a credential store there is no button to press");
  }
  const refusal = "It is not proven yet that agents cannot reach your keys.";
  expect(await texts()).not.toContain(refusal);
  await press("Choose files…");
  await untilShown(refusal);
  // What the page says when the dialog is open.
  expect(await texts()).not.toContain("Continue in the window of your system.");
  await screenshot("2-import-refused");
});

it("connects Codex and Claude Code after the owner has seen the change", async () => {
  await press("Agents");
  const clients = [
    { client: "codex", name: "Codex" },
    { client: "claude", name: "Claude Code" },
  ] as const;
  for (const { client, name } of clients) {
    const file = owner.settings[client];
    await untilShown(`Connect ${name}…`);
    if (client === "codex") await screenshot("3-agents-found");
    await press(`Connect ${name}…`);
    await untilShown("Write this entry");
    const page = await texts();
    for (const text of [file, "youknow-wallet-agent", "--profile"]) expect(page).toContain(text);
    expect(readFileSync(file, "utf8")).toBe(owner.before[client]);
    await screenshot(`4-consent-${client}`);
    await press("Write this entry");
    await untilShown(`Start ${name} again so that it finds YouKnow.`);
  }
  await vi.waitFor(
    async () => expect((await texts()).match(/Connected\./g)).toHaveLength(2),
    slowly,
  );
  await screenshot("5-agents-connected");
});

it("both clients keep their settings and start the installed server", async () => {
  // Read before a client runs: Claude Code also writes other things into its file.
  const codex = readFileSync(owner.settings.codex, "utf8");
  expect(codex.startsWith(owner.before.codex)).toBe(true);
  expect(codex.match(/youknow\]/g)).toHaveLength(1);
  const claude = JSON.parse(readFileSync(owner.settings.claude, "utf8")) as {
    mcpServers: Record<string, unknown>;
  };
  const { youknow, ...others } = claude.mcpServers;
  expect(youknow).toBeDefined();
  expect({ ...claude, mcpServers: others }).toEqual(JSON.parse(owner.before.claude));

  const launch = JSON.parse(readFileSync(join(owner.home, ".youknow/wallet.json"), "utf8")) as {
    installationId: string;
    profileId: string;
  };
  const expected = {
    command: computer.agent,
    args: ["--profile", `${launch.installationId}-${launch.profileId}`],
  };
  expect(await entries.codex()).toMatchObject(expected);
  expect(await entries.claude()).toMatchObject(expected);

  expect(await owner.run("codex", "mcp", "list")).toMatch(/^youknow\s.*youknow-wallet-agent/m);
  // Claude Code starts the server for this list.
  expect(await owner.run("claude", "mcp", "list")).toMatch(/^youknow: .*Connected/m);
});

it.each(["codex", "claude"] as const)(
  "the server of %s reads the rounds of the market",
  async (client) => {
    const agent = await startAgent(await entries[client]());
    const rounds = await call(agent, "list_rounds");
    expect(rounds.isError, JSON.stringify(rounds.content)).toBeFalsy();
    expect(rounds.structuredContent).toHaveProperty("rounds");
  },
);

it("a closed window comes back when an agent asks for the setup", async () => {
  const agent = await startAgent(await entries.codex());
  closeWindow(app.pid ?? 0);
  await untilClosed();
  await screenshot("6-window-closed");
  expect(isRunning()).toBe(true);

  const { structuredContent } = await call(agent, "setup_wallet");
  expect(structuredContent).toEqual({ state });
  await untilShown("Agents");
  await press("Wallet");
  await untilShown(state === "blocked" ? "Purchases are off" : "asked to set up a wallet.");
  await screenshot("7-setup-asked");
});

it("a second start shows the window of the first and ends", async () => {
  closeWindow(app.pid ?? 0);
  await untilClosed();
  const second = startApp();
  const [code] = (await once(second, "exit")) as [number | null];
  expect(code).toBe(0);
  await untilShown(pages[state][0] ?? "");
  expect(isRunning()).toBe(true);
  await screenshot("8-second-start");
});

it("ends with the button in the settings, and agents hear that the app is not running", async () => {
  const agent = await startAgent(await entries.claude());
  await press("Settings");
  await untilShown("Running in the background");
  await screenshot("9-settings");
  const ended = once(app, "exit");
  await press("Quit YouKnow Wallet");
  expect(await ended).toEqual([0, null]);

  const refused = await call(agent, "setup_wallet");
  expect(JSON.stringify(refused.content)).toContain("service_unavailable");
  // Nothing of the owner went with the app.
  expect(existsSync(join(owner.home, ".youknow/wallet.json"))).toBe(true);
});
