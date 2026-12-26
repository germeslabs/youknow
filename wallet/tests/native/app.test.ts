import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { serviceAddress } from "#/config/launch";
import { errorTexts } from "#/contracts/public";
import { type Connection, createFrameReader, encodeFrame } from "#/ipc";
import { connectLocal } from "#/ipc/transport";

/**
 * The finished app and the finished local server as two real processes. A temporary home folder keeps both away from the
 * wallet of whoever runs this. No credential, no Coinbase and no market takes part.
 */
const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const suffix = process.platform === "win32" ? ".exe" : "";
const app = path(`../../desktop/target/release/youknow-wallet${suffix}`);
// Windows takes a drive letter for a protocol here, so this one is a URL.
const network = new URL("../server/fake-network.ts", import.meta.url).href;
const agentArgs = ["--import", network, path("../../dist/agent.js")];

// The temporary folder of macOS is so long that the path of a socket in it does not fit.
const home = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "yk-"));
// Windows does not name a folder of the user that is not there, and the window keeps its files in this one.
if (process.platform === "win32") mkdirSync(join(home, "AppData", "Local"), { recursive: true });
const env = Object.fromEntries(
  // oxlint-disable-next-line node/no-process-env -- the app needs the desktop session of this run
  Object.entries({ ...process.env, HOME: home, USERPROFILE: home }).filter(
    (one): one is [string, string] => one[1] !== undefined,
  ),
);
let launch: { installationId: string; profileId: string };
const address = () => serviceAddress(launch, { home });

const started: ChildProcess[] = [];
function startApp(inHome = home): ChildProcess {
  // The app must not pass this on to its service.
  const child = spawn(app, {
    env: { ...env, HOME: inHome, USERPROFILE: inHome, NODE_OPTIONS: "--no-warnings" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  started.push(child);
  return child;
}
const isListening = async () => {
  const connection = await connectLocal(address());
  connection?.close();
  return connection !== undefined;
};
const untilListening = () =>
  vi.waitFor(async () => expect(await isListening()).toBe(true), {
    timeout: 30_000,
    interval: 250,
  });
async function kill(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = once(child, "exit");
  child.kill("SIGKILL");
  await ended;
}

const clients: Client[] = [];
async function startAgent(): Promise<Client> {
  const client = new Client({ name: "test", version: "1" });
  const profile = `${launch.installationId}-${launch.profileId}`;
  const args = [...agentArgs, "--profile", profile];
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args, env, stderr: "ignore" }),
  );
  clients.push(client);
  return client;
}
const setup = (client: Client) => client.callTool({ name: "setup_wallet", arguments: {} });
const textOf = ({ content }: Awaited<ReturnType<typeof setup>>) =>
  content[0]?.type === "text" ? (JSON.parse(content[0].text) as unknown) : undefined;
const unavailable = {
  error: { code: "service_unavailable", message: errorTexts.service_unavailable },
};

beforeAll(async () => {
  const first = startApp();
  const settings = join(home, ".youknow", "wallet.json");
  await vi.waitFor(() => expect(existsSync(settings)).toBe(true), { timeout: 30_000 });
  launch = JSON.parse(readFileSync(settings, "utf8")) as typeof launch;
  await untilListening();
  await kill(first);
});
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
  for (const child of started.splice(0)) await kill(child);
});
afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 10 }));

it("the agent reads the market without the app, and finds the app once it is open", async () => {
  const agent = await startAgent();
  const refused = await setup(agent);
  expect(refused.isError).toBe(true);
  expect(textOf(refused)).toEqual(unavailable);
  const rules = await agent.callTool({ name: "get_rules", arguments: {} });
  expect(rules.isError).toBeFalsy();

  // The same agent process, after a start, a crash and another start of the app.
  const first = startApp();
  await untilListening();
  expect(textOf(await setup(agent))).toEqual({ state: "unconfigured" });
  await kill(first);
  expect(textOf(await setup(agent))).toEqual(unavailable);
  startApp();
  await untilListening();
  expect(textOf(await setup(agent))).toEqual({ state: "unconfigured" });
});

it("two clients and a second start of the app use the same app", async () => {
  const first = startApp();
  await untilListening();
  const agents = await Promise.all([startAgent(), startAgent()]);
  const answers = await Promise.all(agents.flatMap((agent) => [setup(agent), setup(agent)]));
  for (const answer of answers) {
    expect(answer.structuredContent).toEqual({ state: "unconfigured" });
    expect(textOf(answer)).toEqual({ state: "unconfigured" });
  }

  const second = startApp();
  if (second.exitCode === null) await once(second, "exit");
  expect(second.exitCode).toBe(0);
  expect(first.exitCode).toBeNull();
  expect(await isListening()).toBe(true);
});

/** A program of another user, as far as one user can play it: a different home, and a file that anybody could make. */
describe.runIf(process.platform === "darwin")("another user of the same Mac", () => {
  it("has an app of their own", async () => {
    const first = startApp();
    await untilListening();
    const otherHome = mkdtempSync("/tmp/yk-");
    const other = startApp(otherHome);
    try {
      const settings = join(otherHome, ".youknow", "wallet.json");
      await vi.waitFor(
        async () => {
          const theirs = JSON.parse(readFileSync(settings, "utf8")) as typeof launch;
          const connection = await connectLocal(serviceAddress(theirs, { home: otherHome }));
          connection?.close();
          expect(connection).toBeDefined();
        },
        { timeout: 30_000, interval: 250 },
      );
      expect([first.exitCode, other.exitCode]).toEqual([null, null]);
    } finally {
      await kill(other);
      rmSync(otherHome, { recursive: true, force: true });
    }
  });

  it("cannot end the start with a socket in /tmp", async () => {
    const shared = "/tmp/markets_youknow_wallet_si.sock";
    rmSync(shared, { force: true });
    const visits: unknown[] = [];
    const server = createServer((socket) => void visits.push(socket.destroy())).listen(shared);
    await once(server, "listening");
    try {
      const child = startApp();
      await untilListening();
      expect(child.exitCode).toBeNull();
      expect(visits).toEqual([]);
    } finally {
      server.close();
    }
  });
});

describe("a program that speaks to the app by itself", () => {
  const id = () => crypto.randomUUID().replaceAll("-", "");
  async function speak() {
    startApp();
    await untilListening();
    const connection = (await connectLocal(address())) as Connection;
    const read = createFrameReader();
    const answers: { result?: { session: string }; error?: { code: string } }[] = [];
    connection.onData((bytes) => answers.push(...(read(bytes) as typeof answers)));
    return async (message: object) => {
      connection.send(encodeFrame({ v: 1, id: id(), ...message }));
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      return answers.pop();
    };
  }

  it("gets nothing for a wrong profile", async () => {
    const ask = await speak();
    const payload = { installationId: launch.installationId, profileId: "seller" };
    expect((await ask({ op: "hello", payload }))?.error).toEqual({ code: "unbound" });
    // The service has closed this connection, so the made-up session needs another one.
    const askAgain = await speak();
    const session = "5e".repeat(32);
    const answer = await askAgain({ op: "setup_wallet", session, payload: {} });
    expect(answer?.error).toEqual({ code: "unbound" });
  });

  it("cannot name a file, a command, a text to sign or an approval", async () => {
    const ask = await speak();
    const { installationId, profileId } = launch;
    const hello = await ask({ op: "hello", payload: { installationId, profileId } });
    const session = hello?.result?.session;
    const entry = `84532/0x${"0a".repeat(20)}/7`;
    for (const [op, payload] of [
      ["setup_wallet", { path: "/tmp/key.json" }],
      ["setup_wallet", { command: "id" }],
      ["open_forecast", { entry, message: "a text to sign" }],
      ["buy_forecast", { entry, maxPrice: "1", approval: true }],
      ["sign_typed_data", {}],
    ] as const)
      expect((await ask({ op, session, payload }))?.error, op).toEqual({ code: "invalid_request" });
    // And a purchase of the right form is refused as well: there is no wallet.
    const buy = await ask({ op: "buy_forecast", session, payload: { entry, maxPrice: "1" } });
    expect(buy?.error).toEqual({ code: "wallet_not_configured" });
  });
});

describe.runIf(process.platform === "linux")("the processes of the app", () => {
  function treeOf(child: ChildProcess): string[] {
    const tree = [String(child.pid)];
    for (const pid of tree)
      for (const task of readdirSync(`/proc/${pid}/task`))
        tree.push(
          ...readFileSync(`/proc/${pid}/task/${task}/children`, "utf8").split(" ").filter(Boolean),
        );
    return tree;
  }
  const isService = (pid: string) => {
    try {
      return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("runtime/service.js");
    } catch {
      return false;
    }
  };
  const servicesOf = (child: ChildProcess) => treeOf(child).filter(isService);
  async function startWithService() {
    const child = startApp();
    await vi.waitFor(() => expect(servicesOf(child)).toHaveLength(1), { timeout: 30_000 });
    return { child, service: servicesOf(child)[0] ?? "" };
  }

  it("a service that dies is started again, and there is only one", async () => {
    const { child, service } = await startWithService();
    const agents = await Promise.all([startAgent(), startAgent()]);
    for (const agent of agents)
      expect(textOf(await setup(agent))).toEqual({ state: "unconfigured" });
    process.kill(Number(service), "SIGKILL");
    // The same two agents, without a restart of anything by hand.
    for (const agent of agents)
      await vi.waitFor(
        async () => expect(textOf(await setup(agent))).toEqual({ state: "unconfigured" }),
        { timeout: 20_000, interval: 100 },
      );
    const now = servicesOf(child);
    expect(now).toHaveLength(1);
    expect(now).not.toContain(service);
  });

  it("the service ends with a crash of the app and gets no foreign settings", async () => {
    const { child, service } = await startWithService();
    const names = readFileSync(`/proc/${service}/environ`, "utf8")
      .split("\0")
      .map((line) => line.split("=")[0])
      .filter(Boolean);
    const allowed = ["HOME", "USERPROFILE", "TMPDIR", "TEMP", "TMP"];
    expect(names.filter((name) => !allowed.includes(name ?? ""))).toEqual([]);
    await kill(child);
    await vi.waitFor(() => expect(isService(service)).toBe(false), { timeout: 5_000 });
  });

  it("opens no port, also not for a debugger", async () => {
    const { child, service } = await startWithService();
    const agent = await startAgent();
    await setup(agent);
    process.kill(Number(service), "SIGUSR1");
    await setup(agent);
    const sockets = new Set(
      treeOf(child).flatMap((pid) =>
        readdirSync(`/proc/${pid}/fd`).flatMap((fd) => {
          try {
            return /^socket:\[(\d+)\]$/.exec(readlinkSync(`/proc/${pid}/fd/${fd}`))?.[1] ?? [];
          } catch {
            // Closed in the meantime.
            return [];
          }
        }),
      ),
    );
    const LISTEN = "0A";
    // A system without IPv6 has no second table.
    const tables = ["/proc/net/tcp", "/proc/net/tcp6"].filter((table) => existsSync(table));
    const ports = tables.flatMap((table) =>
      readFileSync(table, "utf8")
        .split("\n")
        .slice(1)
        .map((line) => line.trim().split(/\s+/))
        .filter((fields) => fields[3] === LISTEN && sockets.has(fields[9] ?? "")),
    );
    expect(sockets.size).toBeGreaterThan(0);
    expect(ports).toEqual([]);
  });
});
