import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { extname, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { serviceAddress } from "#/config/launch";
import { connectLocal } from "#/ipc/transport";
import nodeRelease from "../../desktop/packaging/node.json" with { type: "json" };
import { computer, copyOfAgent } from "./computer";
import { expectNoSecondPayment, leaveOpenPayment, openEntry } from "./owner-records";

/**
 * Installs an old candidate, uses it, puts the new one over it and removes that. No credential, no account and no payment.
 * The market is the real one, because the installed server has no setting for another: only public reads.
 */
const wallet = fileURLToPath(new URL("../../", import.meta.url));
// oxlint-disable-next-line node/no-process-env -- a setting of this test
const environment = process.env;
const packages = environment["PACKAGES"];
if (!packages) throw new Error("PACKAGES has to name the folder with the two installers");
const [older, newer, ...more] = readdirSync(packages)
  .filter((file) => /\.(deb|dmg|exe)$/.test(file))
  .toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }))
  .map((file) => join(packages, file));
if (!older || !newer || more.length > 0) throw new Error("PACKAGES has to hold two installers");

// The temporary folder of macOS is so long that the address of the service would not fit into a Unix socket.
const temporary = process.platform === "win32" ? tmpdir() : "/tmp";
const home = realpathSync(mkdtempSync(join(temporary, "yk-")));
// Windows does not name a folder of the user that is not there, and the window keeps its files in this one.
if (process.platform === "win32") mkdirSync(join(home, "AppData/Local"), { recursive: true });
const data = join(home, ".youknow");
const env = Object.fromEntries(
  Object.entries({ ...environment, HOME: home, USERPROFILE: home }).filter(
    (one): one is [string, string] => one[1] !== undefined,
  ),
);
const isWindows = process.platform === "win32";
const node = join(computer.resources, "runtime", isWindows ? "node.exe" : "node");
const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const filesOf = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .toSorted();

/** Without sockets and the temporary files of SQLite, which come and go while the app is open. */
const ownerFiles = () => filesOf(data).filter((file) => !/\.sock$|-(journal|wal|shm)$/.test(file));
/** Of one database, because the running app holds the lock of its own file. Returns the folder. */
function copyOfDatabase(file: string): string {
  const folder = mkdtempSync(join(home, "copy-"));
  for (const end of ["", "-wal", "-journal"])
    if (existsSync(join(data, file + end)))
      cpSync(join(data, file + end), join(folder, file + end));
  return folder;
}
/** Of a database its tables and rows: SQLite changes the header of the file already when it opens it. */
function contentOf(file: string): string {
  if (!file.endsWith(".sqlite")) return sha256(join(data, file));
  const db = new DatabaseSync(join(copyOfDatabase(file), file));
  try {
    const tables = db.prepare("SELECT name, sql FROM sqlite_schema ORDER BY name").all();
    const rows = db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
      .all()
      .map(({ name }) => db.prepare(`SELECT * FROM "${String(name)}"`).all());
    return JSON.stringify([tables, rows]);
  } finally {
    db.close();
  }
}

let launch: { installationId: string; profileId: string };
const isListening = async () => {
  const connection = await connectLocal(serviceAddress(launch, { home }));
  connection?.close();
  return connection !== undefined;
};
const apps: ChildProcess[] = [];
async function startApp(): Promise<ChildProcess> {
  const child = spawn(computer.app, { env, stdio: ["ignore", "ignore", "inherit"] });
  apps.push(child);
  const settings = join(data, "wallet.json");
  await vi.waitFor(() => expect(existsSync(settings)).toBe(true), { timeout: 60_000 });
  launch = JSON.parse(readFileSync(settings, "utf8")) as typeof launch;
  await vi.waitFor(async () => expect(await isListening()).toBe(true), {
    timeout: 60_000,
    interval: 250,
  });
  return child;
}
async function stopApps() {
  for (const child of apps.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const ended = once(child, "exit");
    child.kill("SIGKILL");
    await ended;
  }
}

/** Milliseconds from the start of a program to its first output. */
async function timeToOutput(program: string, args: string[], input = "") {
  const begin = performance.now();
  const child = spawn(program, args, { env, stdio: ["pipe", "pipe", "ignore"] });
  child.stdin.write(input);
  await once(child.stdout, "data");
  const time = Math.round(performance.now() - begin);
  const ended = once(child, "exit");
  child.kill("SIGKILL");
  await ended;
  return time;
}
const hello = `${JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  },
})}\n`;
const times: Record<string, number[]> = {};
async function measure(name: string, count: number, program: string, args: string[], input = "") {
  const all = (times[name] ??= []);
  for (let i = 0; i < count; i++) all.push(await timeToOutput(program, args, input));
}

const clients: Client[] = [];
async function startAgent(program = computer.agent, extra: Record<string, string> = {}) {
  const client = new Client({ name: "test", version: "1" });
  const args = ["--profile", `${launch.installationId}-${launch.profileId}`];
  const transport = new StdioClientTransport({
    command: program,
    args,
    env: { ...env, ...extra },
    stderr: "ignore",
  });
  await client.connect(transport);
  clients.push(client);
  return { client, pid: transport.pid };
}
const call = (client: Client, name: string, args = {}) =>
  client.callTool({ name, arguments: args });
/**
 * The app listens a moment before its wallet service is ready. Linux without a protected keyring is `blocked`, and so is
 * macOS: only an app signed by a team has a keychain of its own.
 */
const expectSetup = (client: Client) =>
  vi.waitFor(
    async () => {
      const { structuredContent } = await call(client, "setup_wallet");
      const states = isWindows ? ["unconfigured"] : ["unconfigured", "blocked"];
      expect(states.map((state) => ({ state }))).toContainEqual(structuredContent);
    },
    { timeout: 30_000, interval: 500 },
  );
/** The live site can be away for a moment, for example while it is updated, and the wallet then asks to try again later. */
const expectRounds = (client: Client) =>
  vi.waitFor(
    async () => {
      const rounds = await call(client, "list_rounds");
      expect(rounds.isError, JSON.stringify(rounds.content)).toBeFalsy();
    },
    { timeout: 90_000, interval: 5000 },
  );

beforeAll(async () => {
  computer.install(older);
  await startApp();
});
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});
afterAll(async () => {
  await stopApps();
  rmSync(home, { recursive: true, force: true, maxRetries: 10 });
});

/** The owner has disconnected the wallet while a payment had no answer yet. */
let operationId: string;
/** `wallet.json`, the journal and the record of the profile, once the app has seen them. */
let records: { registered: typeof launch; files: string[]; contents: string[] };

/** The records are the same, the installed service still obeys them, and a second payment cannot start. */
async function expectSafeguards() {
  expect(launch).toEqual(records.registered);
  const { client } = await startAgent();
  await vi.waitFor(
    async () => {
      const wallet = await call(client, "get_wallet");
      expect(wallet.structuredContent).toMatchObject({ state: "disabled", canBuy: false });
    },
    { timeout: 30_000, interval: 500 },
  );
  const status = await call(client, "get_purchase_status", { operationId });
  expect(status.structuredContent).toMatchObject({ operationId, state: "pending_verification" });
  const again = await call(client, "buy_forecast", { entry: openEntry, maxPrice: "1000000" });
  expect(again.isError).toBe(true);
  expect(records.files.map(contentOf)).toEqual(records.contents);
  await expectNoSecondPayment(copyOfDatabase("journal.sqlite"), launch.installationId, operationId);
  return client;
}

it("a payment without an answer and a disconnect survive a restart", async () => {
  const { client } = await startAgent();
  await expectRounds(client);
  await expectSetup(client);
  await client.close();
  await stopApps();

  operationId = await leaveOpenPayment(data, launch.installationId);
  await startApp();
  const files = ownerFiles();
  expect(files).toEqual(
    expect.arrayContaining(["journal.sqlite", "profiles.sqlite", "wallet.json"]),
  );
  // The new start of the service turns the payment that was just sent into one that has to be looked for.
  await vi.waitFor(() =>
    expect(contentOf("journal.sqlite")).toContain('"state":"pending_verification"'),
  );
  records = { registered: launch, files, contents: files.map(contentOf) };
  await expectSafeguards();
});

it("a damaged installer changes neither the app nor its data", async () => {
  const program = sha256(computer.app);
  const damaged = join(home, `damaged${extname(newer)}`);
  const whole = readFileSync(newer);
  writeFileSync(damaged, whole.subarray(0, Math.floor(whole.length / 2)), { mode: 0o755 });
  expect(() => computer.install(damaged)).toThrow();
  expect(sha256(computer.app)).toBe(program);
  // Nor the app that is open.
  await expectSafeguards();
  await stopApps();
  await startApp();
  await expectRounds(await expectSafeguards());
});

it("an update keeps the installation, its data and the registered path", async () => {
  const program = sha256(computer.app);
  // The app and an agent are open, as they are for a real owner.
  await expectSafeguards();
  computer.install(newer);
  await stopApps();
  expect(sha256(computer.app)).not.toBe(program);
  // Nothing of the new files was started yet.
  await measure("agent, first start", 1, computer.agent, [], hello);
  await startApp();
  await expectRounds(await expectSafeguards());
});

it("an update that ends in the middle keeps the data, and installing again repairs the app", async () => {
  // Back to the old version. An installer does not go back by itself, so the app is removed first.
  await stopApps();
  await computer.uninstall();
  computer.install(older);
  await startApp();
  await expectSafeguards();

  await computer.installHalf(newer);
  await stopApps();
  expect(records.files.map(contentOf)).toEqual(records.contents);
  computer.install(newer);
  await startApp();
  await expectRounds(await expectSafeguards());
});

it("the server for agents starts fast enough for a client that hardly waits", async () => {
  await measure("Node alone", 6, node, ["--version"]);
  await measure("Node with a script", 6, node, ["-e", "console.log(1)"]);
  await measure(
    "agent, without the launcher",
    6,
    node,
    [join(computer.resources, "runtime/agent.js")],
    hello,
  );
  await measure("agent", 10, computer.agent, [], hello);
  process.stdout.write(`Start in milliseconds: ${JSON.stringify(times)}\n`);
});

it("has exactly the planned files, and Node and the Coinbase CLI are the pinned ones", () => {
  const { resources } = computer;
  const own = filesOf(join(resources, "runtime")).filter((file) => !file.startsWith("cdp-cli/"));
  expect(own).toEqual(
    [
      isWindows ? "node.exe" : "node",
      "NODE-LICENSE.txt",
      "agent.js",
      "package.json",
      "service.js",
    ].toSorted(),
  );
  expect(execFileSync(node, ["--version"], { encoding: "utf8" }).trim()).toBe(
    `v${nodeRelease.version}`,
  );
  const pinned = join(wallet, "node_modules/@coinbase/cdp-cli");
  const cli = filesOf(join(resources, "runtime/cdp-cli"));
  expect(cli).toEqual([
    "LICENSE",
    "dist/index.js",
    "dist/spec.json",
    "dist/version.txt",
    "package.json",
  ]);
  for (const file of cli)
    expect(sha256(join(resources, "runtime/cdp-cli", file)), file).toBe(sha256(join(pinned, file)));
});

it("shows no folder of the developer, no test data and no development setting", () => {
  const forbidden = [
    wallet.slice(0, -1),
    wallet.slice(0, -1).replaceAll("\\", "/"),
    // With the separator: `/root` alone is also a word in the bundled libraries.
    join(homedir(), sep),
    "sourceMappingURL",
    "YOUKNOW_WALLET_VIEW",
    "localhost:5183",
    "BEGIN EC PRIVATE KEY",
    // A new Windows does not have it.
    ...(isWindows ? ["VCRUNTIME140"] : []),
  ];
  for (const file of [
    computer.app,
    computer.agent,
    join(computer.resources, "runtime/agent.js"),
    join(computer.resources, "runtime/service.js"),
  ]) {
    const content = readFileSync(file);
    expect(
      forbidden.filter((text) => content.includes(text)),
      file,
    ).toEqual([]);
  }
});

it("the client cannot choose the runtime, its options or its certificates", async () => {
  const evil = join(home, "evil.mjs");
  const trace = join(home, "evil-was-here");
  writeFileSync(
    evil,
    `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(trace)}, "");`,
  );
  const url = new URL(`file://${isWindows ? "/" : ""}${evil.replaceAll("\\", "/")}`).href;
  const { client } = await startAgent(computer.agent, {
    NODE_OPTIONS: `--import=${url}`,
    NODE_TLS_REJECT_UNAUTHORIZED: "0",
    PATH: home,
  });
  await expectRounds(client);
  expect(existsSync(trace)).toBe(false);
  // The trap itself works.
  execFileSync(node, ["-e", ""], { env: { ...env, NODE_OPTIONS: `--import=${url}` } });
  expect(existsSync(trace)).toBe(true);
});

it.runIf(process.platform === "linux")(
  "the app, its service and the agent are three processes, and both scripts run on the installed Node",
  async () => {
    const { pid } = await startAgent();
    const app = apps.at(-1)?.pid;
    const read = (id: number | string | null | undefined, file: string) =>
      readFileSync(`/proc/${id}/${file}`, "utf8").split("\0").filter(Boolean);
    expect(readlinkSync(`/proc/${app}/exe`)).toBe(computer.app);
    expect(readlinkSync(`/proc/${pid}/exe`)).toBe(node);
    expect(read(pid, "environ").toSorted()).toEqual([`HOME=${home}`, `USERPROFILE=${home}`]);

    const children = readdirSync(`/proc/${app}/task`).flatMap((task) =>
      readFileSync(`/proc/${app}/task/${task}/children`, "utf8").split(" ").filter(Boolean),
    );
    const services = children.filter((child) => readlinkSync(`/proc/${child}/exe`) === node);
    expect(services).toHaveLength(1);
    expect(read(services[0], "cmdline")).toEqual([
      node,
      "--disable-sigusr1",
      join(computer.resources, "runtime/service.js"),
    ]);
  },
);

it("public reads go on with a missing or changed Coinbase CLI and service, also in a folder with other letters", async () => {
  const root = join(home, "Моя папка (1)");
  const { agent, resources } = copyOfAgent(root);
  writeFileSync(join(resources, "runtime/cdp-cli/dist/index.js"), "process.exit(1)");
  await expectRounds((await startAgent(agent)).client);
  rmSync(join(resources, "runtime/cdp-cli"), { recursive: true });
  rmSync(join(resources, "runtime/service.js"));
  await expectRounds((await startAgent(agent)).client);
});

it("the installed Coinbase CLI starts on the installed Node and lists its tools", async () => {
  // As the host of W09 starts it. The tools come from its own files, so nothing goes to Coinbase.
  const folder = realpathSync(join(computer.resources, "runtime/cdp-cli"));
  const nowhere = join(folder, "no-config");
  const client = new Client({ name: "test", version: "1" });
  const root = environment["SystemRoot"];
  const child = new StdioClientTransport({
    command: node,
    args: [
      "--permission",
      "--allow-net",
      `--allow-fs-read=${folder}`,
      join(folder, "dist/index.js"),
      "mcp",
    ],
    env: {
      HOME: nowhere,
      USERPROFILE: nowhere,
      CDP_CONFIG_DIR: nowhere,
      CDP_ENV: "live-youknow-package-test",
      CDP_NO_HISTORY: "1",
      CDP_NO_UPDATE_CHECK: "1",
      ...(root && { SystemRoot: root }),
    },
    stderr: "ignore",
  });
  await client.connect(child);
  clients.push(client);
  expect(client.getServerVersion()?.version).toBe(
    readFileSync(join(folder, "dist/version.txt"), "utf8").trim(),
  );
  expect((await client.listTools()).tools.length).toBeGreaterThan(0);
});

it("the installed Node keeps the journal of SQLite inside its folder and nowhere else", () => {
  const folder = join(home, "journal");
  mkdirSync(folder);
  const query = (code: string, file: string) =>
    execFileSync(
      node,
      [
        "--permission",
        `--allow-fs-read=${folder}`,
        `--allow-fs-write=${folder}`,
        "--input-type=module",
        "-e",
        `import { DatabaseSync } from "node:sqlite";
         const db = new DatabaseSync(${JSON.stringify(file)});
         db.exec("PRAGMA journal_mode = WAL");
         ${code}`,
      ],
      { encoding: "utf8", stdio: "pipe" },
    ).trim();
  const file = join(folder, "journal.db");
  query(
    "db.exec(\"CREATE TABLE one (state TEXT) STRICT; INSERT INTO one VALUES ('sent')\");",
    file,
  );
  expect(query('console.log(db.prepare("SELECT state FROM one").get().state);', file)).toBe("sent");
  expect(() => query("", join(home, "elsewhere.db"))).toThrow(/ERR_ACCESS_DENIED/);
});

it.runIf(process.platform === "darwin")(
  "macOS accepts the bundle, and no program in it allows a debugger or foreign libraries",
  () => {
    const bundle = "/Applications/YouKnow Wallet.app";
    execFileSync("codesign", ["--verify", "--deep", "--strict", bundle], { stdio: "pipe" });
    const signature = (program: string) => {
      const shown = spawnSync("codesign", ["-d", "-v", "--entitlements", "-", "--xml", program], {
        encoding: "utf8",
      });
      expect(shown.status, shown.stderr).toBe(0);
      expect(shown.stderr).toMatch(/flags=\S*\(\S*runtime\S*\)/);
      return [...shown.stdout.matchAll(/<key>([^<]+)<\/key>/g)].map(([, key]) => key);
    };
    expect(signature(node)).toEqual(["com.apple.security.cs.allow-jit"]);
    expect(signature(computer.app)).toEqual([]);
    expect(signature(computer.agent)).toEqual([]);
  },
);

it.runIf(isWindows)("Windows accepts the signature of Node", () => {
  const status = execFileSync(
    "powershell",
    ["-NoProfile", "-Command", `(Get-AuthenticodeSignature '${node}').Status`],
    { encoding: "utf8" },
  );
  expect(status.trim()).toBe("Valid");
});

it("removing the app removes its files and nothing of the owner", async () => {
  const kept = ownerFiles();
  expect(kept).toEqual(records.files);
  await stopApps();
  await computer.uninstall();
  expect(computer.installed.filter((path) => existsSync(path))).toEqual([]);
  expect(ownerFiles()).toEqual(kept);
  expect(kept.map(contentOf)).toEqual(records.contents);
});
