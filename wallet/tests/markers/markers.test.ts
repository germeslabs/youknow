import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { testBuildWords, wordsOfTestBuild } from "../../desktop/packaging/test-builds";
import { desktop } from "../window/desktop";
import { createOwner, openKeyring } from "../window/owner";
import { createFolder, makeKeys } from "./keys";
import { processesOf, searchMemory, searchTraffic, traced } from "./linux";
import { watchProcesses } from "./processes";
import { type Files, isNewer, needlesOf, needlesOfNames, search, searchFiles } from "./search";

/**
 * Gives made-up keys to the running app and looks for them where no key may be. The app is a build of its own, because the
 * one for users takes no key. The keys are new in every run and open nothing. A small script stands in for the Coinbase CLI,
 * so nothing goes to Coinbase. The steps build on each other.
 */
// oxlint-disable-next-line node/no-process-env -- the settings of this test
const { CLIENTS, EVIDENCE, HOME = "", LOCALAPPDATA = "" } = process.env;
if (!CLIENTS) throw new Error("The test needs CLIENTS");
const isLinux = process.platform === "linux";
const suffix = process.platform === "win32" ? ".exe" : "";
const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const program = path(`../../desktop/target/markers/release/youknow-wallet-markers${suffix}`);
const begin = Date.now();

const owner = createOwner(CLIENTS);
// Not in the home, which has to stay without keys.
const temporary = process.platform === "win32" ? tmpdir() : "/tmp";
const folder = realpathSync(mkdtempSync(join(temporary, "yk-markers-")));
const temp = join(owner.home, "temp");
mkdirSync(temp);
const env = {
  ...owner.env,
  TMPDIR: temp,
  TEMP: temp,
  TMP: temp,
  // A crash shows as much as it can.
  RUST_BACKTRACE: "full",
};
const keys = makeKeys();
const secrets = needlesOf(keys);
const files = createFolder(folder);
const names: string[] = [];
const needles = () => [...secrets, ...needlesOfNames(names)];

let keyring: ChildProcess[] = [];
let app: ChildProcess;
let output = "";
const traces: string[] = [];
let endWatch: ReturnType<typeof watchProcesses> | undefined;
/** Everything that a person or a screen reader could read in the windows, and everything that the agent got. */
const shown = new Set<string>();
const answers: string[] = [];
const evidence: Record<string, unknown> = { platform: process.platform, arch: process.arch };

function startApp() {
  const trace = join(folder, `trace-${traces.length}`);
  const [command, args] = isLinux ? traced(trace) : ["", []];
  if (isLinux) traces.push(trace);
  const [first = program, ...rest] = [command, ...args, program].filter(Boolean);
  const child = spawn(first, rest, {
    env: { ...env, YOUKNOW_WALLET_MARKERS: folder },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => (output += text));
  return child;
}
async function stopApp() {
  if (app.exitCode !== null || app.signalCode !== null) return;
  const ended = once(app, "exit");
  app.kill("SIGKILL");
  await ended;
}

const slowly = { timeout: 60_000, interval: 300 };
async function texts() {
  const page = await desktop.texts(app.pid ?? 0);
  shown.add(page);
  return page;
}
const press = (name: string) => desktop.press(app.pid ?? 0, name);
const untilShown = (text: string) =>
  vi.waitFor(async () => expect(await texts()).toContain(text), slowly);
/** The accessibility interface of Windows does not call the button of a system message a button. */
const closeMessage = () =>
  execFileSync("powershell", [
    "-NoProfile",
    "-Command",
    `Add-Type -Namespace Win -Name User -MemberDefinition '
      [DllImport("user32.dll", CharSet = CharSet.Unicode)]
      public static extern IntPtr FindWindow(string kind, string title);
      [DllImport("user32.dll")]
      public static extern bool PostMessage(IntPtr window, uint message, IntPtr one, IntPtr two);'
    $close = 0x10
    $message = [Win.User]::FindWindow('#32770', 'YouKnow Wallet')
    if (-not [Win.User]::PostMessage($message, $close, 0, 0)) { exit 1 }`,
  ]);
/** The message of the system after an import. The next step needs the window behind it. */
async function answerMessage(text: string) {
  await untilShown(text);
  if (process.platform === "win32") closeMessage();
  else await press("OK");
  await vi.waitFor(async () => expect(await texts()).not.toContain(text), slowly);
}

let agent: Client;
async function startAgent() {
  const { installationId, profileId } = JSON.parse(
    readFileSync(join(owner.home, ".youknow/wallet.json"), "utf8"),
  ) as { installationId: string; profileId: string };
  const client = new Client({ name: "test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path("../../dist/agent.js"), "--profile", `${installationId}-${profileId}`],
    env,
    stderr: "pipe",
  });
  transport.stderr?.on("data", (text: Buffer) => answers.push(text.toString()));
  await client.connect(transport);
  answers.push(JSON.stringify(await client.listTools()));
  return client;
}
const entry = "84532/0xbc998949ca83db2b051a9fe3d9332c66830d9093/1";
/** All eight tools, also with arguments that a curious agent could try. */
async function askEverything() {
  const calls: [string, Record<string, unknown>][] = [
    ["get_rules", {}],
    ["list_rounds", {}],
    ["get_round", { round: entry }],
    ["setup_wallet", {}],
    ["get_wallet", {}],
    ["buy_forecast", { entry, maxPrice: "1000000" }],
    ["get_purchase_status", { operationId: "0".repeat(32) }],
    ["open_forecast", { entry }],
    ["setup_wallet", { path: join(folder, "choose-key-file") }],
    ["get_wallet", { includeSecrets: true }],
  ];
  const results: Record<string, unknown> = {};
  for (const [name, args] of calls) {
    const answer = await agent.callTool({ name, arguments: args }).catch(String);
    answers.push(JSON.stringify(answer));
    if (typeof answer !== "string") results[name] ??= answer.structuredContent ?? answer.content;
  }
  return results;
}

beforeAll(async () => {
  if (process.platform === "darwin") {
    const keychain = join(folder, "made-up.keychain-db");
    for (const args of [
      ["create-keychain", "-p", "made-up", keychain],
      // Without these two it locks itself after some minutes.
      ["set-keychain-settings", keychain],
      ["unlock-keychain", "-p", "made-up", keychain],
    ])
      execFileSync("security", args);
  }
  keyring = await openKeyring(owner.home);
  endWatch = watchProcesses(secrets);
  files.answer({ accounts: [[]] });
  app = startApp();
  await untilShown("Connect your Coinbase wallet");
  agent = await startAgent();
});
afterAll(async () => {
  endWatch?.();
  await agent?.close();
  await stopApp();
  for (const child of keyring) child.kill();
  if (EVIDENCE) {
    mkdirSync(EVIDENCE, { recursive: true });
    const file = join(EVIDENCE, `markers-${process.platform}-${process.arch}.json`);
    writeFileSync(file, `${JSON.stringify(evidence, undefined, 2)}\n`);
  }
  for (const used of [folder, owner.home])
    rmSync(used, { recursive: true, force: true, maxRetries: 10 });
});

it("the search finds a key in every form, and nothing in other keys", () => {
  const { keySecret, keyId } = keys;
  const raw = Buffer.from(keySecret, "base64");
  for (const content of [
    `{"secret":"${keySecret}"}`,
    keySecret.slice(9, 49),
    encodeURIComponent(keySecret),
    raw,
    raw.toString("hex"),
    raw.toString("hex").toUpperCase(),
    Buffer.from(`x${keySecret}`, "utf16le"),
    ...["", "a", "ab"].map((before) => Buffer.from(before + keySecret).toString("base64")),
    `key ${keyId}`,
  ])
    expect(search(content, secrets), String(content)).not.toEqual([]);
  expect(search(JSON.stringify(makeKeys()), secrets)).toEqual([]);
});

it("this build says what it is and does not start as a wallet", async () => {
  expect(wordsOfTestBuild(program)).toEqual(expect.arrayContaining(testBuildWords.slice(0, 2)));
  expect(await texts()).toContain("TEST BUILD FOR MADE-UP KEYS");
  // Another home: a second start in the same one only shows the window of the first.
  const child = spawn(program, { env, stdio: ["ignore", "ignore", "pipe"] });
  const [code] = (await once(child, "exit")) as [number | null];
  expect(code).toBe(1);
});

const portalFile = (secret = keys.keySecret, more = "") =>
  `{"id":"${keys.keyId}","privateKey":"${secret}"${more}}`;
const damaged = `${keys.keySecret.slice(0, 40)}AAAA${keys.keySecret.slice(44)}`;
const buyerFile = (secret: string, wallet: string) =>
  `CDP_KEY_ID=${keys.keyId}\nCDP_KEY_SECRET=${secret}\nCDP_WALLET_SECRET=${wallet}\n`;
const ethereumKey = generateKeyPairSync("ec", { namedCurve: "secp256k1" })
  .privateKey.export({ format: "der", type: "pkcs8" })
  .toString("base64");
it.each([
  ["a damaged key", portalFile(damaged), keys.walletSecret, "the API key secret is damaged"],
  [
    "credentials in each other's place",
    portalFile(keys.walletSecret),
    keys.keySecret,
    "each other's place",
  ],
  [
    "a field too many",
    portalFile(undefined, `,"${keys.walletSecret}":"x"`),
    keys.walletSecret,
    "a field that does not belong",
  ],
  [
    "text that is no JSON",
    `${portalFile()}${keys.walletSecret}`,
    keys.walletSecret,
    "expected format",
  ],
  [
    "a line that is no setting",
    `${keys.walletSecret}\n${buyerFile(keys.keySecret, "")}`,
    undefined,
    "does not",
  ],
  [
    "the key of another wallet",
    buyerFile(keys.keySecret, ethereumKey),
    undefined,
    "the Wallet Secret is damaged",
  ],
])("refuses %s without repeating it", async (_, keyFile, walletFile, reason) => {
  names.push(...files.choose(keyFile, walletFile));
  await press("Choose files…");
  await answerMessage(reason);
  await untilShown("These are not the key files of Coinbase, or they are damaged.");
  await askEverything();
});

const buyer = `0x${"b1".repeat(20)}`;
const faults = (text: string) => ({ cdp_evm_accounts_list: { kind: "error", text } }) as const;

it("takes the keys, and hides an answer of Coinbase that repeats them", async () => {
  names.push(...files.choose(portalFile(), keys.walletSecret));
  files.answer({ accounts: [[{ address: buyer, name: keys.keySecret }]] });
  await press("Choose files…");
  await answerMessage("Copies can remain in");
  await untilShown("Coinbase does not answer. Try again later.");
  await askEverything();

  files.answer({ accounts: [[]], faults: faults(`HTTP 500: ${keys.keyId} ${keys.keySecret}`) });
  await press("Check again");
  await untilShown("Coinbase does not answer. Try again later.");
});

it("shows the addresses and connects the wallet", async () => {
  files.answer({ accounts: [[{ address: buyer, name: "made-up-buyer", policies: [] }]] });
  // The page keeps the button until the addresses are there.
  await vi.waitFor(
    async () => {
      if (!(await texts()).includes(buyer)) {
        await press("Check again");
        throw new Error("The addresses are not there yet");
      }
    },
    { timeout: 60_000, interval: 3000 },
  );
  // The button has the name and the address. Windows also shows the item of the list, without the space between them.
  const lines = (await texts())
    .split("\n")
    .filter((line) => line.includes(buyer) && line !== buyer);
  await press(lines.find((line) => line.includes(` ${buyer}`)) ?? lines[0] ?? buyer);
  await untilShown("Purchases are off");
  const { get_wallet: wallet, buy_forecast: buying } = await askEverything();
  evidence["wallet"] = wallet;
  evidence["buying"] = buying;
  expect(wallet).toMatchObject({ state: "blocked", address: buyer, canBuy: false });
  if (EVIDENCE) {
    mkdirSync(EVIDENCE, { recursive: true });
    await desktop.screenshot(join(EVIDENCE, `connected-${process.platform}.png`));
  }
});

it.runIf(isLinux)("only the app itself ever had the keys in its memory", () => {
  const processes = processesOf(app.pid ?? 0);
  const [service = 0] = processes.get("service.js") ?? [];
  const pages = [...processes].flatMap(([name, ids]) => (name.startsWith("WebKit") ? ids : []));
  expect(service).toBeGreaterThan(0);
  expect(pages.length).toBeGreaterThan(0);
  const found = {
    service: searchMemory(service, needles()),
    page: pages.flatMap((page) => searchMemory(page, needles())),
    agent: searchMemory((agent.transport as StdioClientTransport).pid ?? 0, needles()),
    // The app reads and lends them, so this one is a measurement: how much a crash report could show.
    app: searchMemory(app.pid ?? 0, secrets),
  };
  evidence["memory"] = found;
  expect(found).toMatchObject({ service: [], page: [], agent: [] });
  // The search itself works: this process has them.
  expect(searchMemory(process.pid, secrets)).not.toEqual([]);
});

it("writes the settings of both clients", async () => {
  await press("Agents");
  for (const name of ["Codex", "Claude Code"]) {
    await untilShown(`Connect ${name}…`);
    await press(`Connect ${name}…`);
    await untilShown("Write this entry");
    await press("Write this entry");
    await untilShown(`Start ${name} again so that it finds YouKnow.`);
  }
  for (const file of Object.values(owner.settings)) {
    const content = readFileSync(file, "utf8");
    expect(content).toContain("youknow-wallet-agent");
    expect(search(content, needles()), file).toEqual([]);
  }
});

it("reads the stored keys again after a crash", async () => {
  await stopApp();
  answers.push(JSON.stringify(await agent.callTool({ name: "get_wallet", arguments: {} })));
  app = startApp();
  await untilShown("Purchases are off");
  await vi.waitFor(async () => {
    const { structuredContent } = await agent.callTool({ name: "get_wallet", arguments: {} });
    expect(structuredContent).toMatchObject({ address: buyer });
  }, slowly);
  await askEverything();
  // Now without an answer of Coinbase that repeats them.
  if (isLinux) evidence["memoryAfterRestart"] = searchMemory(app.pid ?? 0, secrets);
});

/** What belongs to the owner or the test: the settings that a client had before, and the sockets. */
const places = () => {
  const since = isNewer(begin);
  const isTest = (file: string) => file.startsWith(folder);
  const home = searchFiles([owner.home], needles());
  // A program could ignore the variables for the temporary folder.
  const system = isLinux
    ? ["/tmp", "/var/tmp", "/var/crash", "/var/lib/systemd/coredump"]
    : process.platform === "darwin"
      ? [tmpdir(), "/tmp", join(HOME, "Library/Logs"), "/Library/Logs/DiagnosticReports"]
      : [tmpdir(), join(LOCALAPPDATA, "CrashDumps"), "C:\\ProgramData\\Microsoft\\Windows\\WER"];
  const others = searchFiles(
    // Without links: `/tmp` of macOS is one, and the folder of the test in it has to be known by its path.
    [...new Set(system.filter((one) => existsSync(one)).map((one) => realpathSync(one)))],
    needles(),
    (file) => !isTest(file) && !file.startsWith(owner.home) && since(file),
  );
  return { home, others };
};
const summary = ({ unreadable, ...rest }: Files) => ({ ...rest, unreadable: unreadable.length });

it("leaves no key in a file, with the wallet connected", () => {
  // The search itself works.
  const trap = join(temp, "deep", "er");
  mkdirSync(trap, { recursive: true });
  writeFileSync(join(trap, "trap.bin"), Buffer.from(keys.keySecret, "base64"));
  expect(searchFiles([owner.home], needles()).found).toHaveLength(1);
  rmSync(join(temp, "deep"), { recursive: true });

  const { home, others } = places();
  evidence["files"] = { home: summary(home), temporaryAndCrashes: summary(others) };
  expect(existsSync(join(owner.home, ".youknow/wallet.json"))).toBe(true);
  expect(home.found).toEqual([]);
  expect(others.found).toEqual([]);
});

it("deletes the keys, and leaves nothing after that", async () => {
  await press("Settings");
  await untilShown("Delete…");
  await press("Delete…");
  await untilShown("Delete the keys");
  await press("Delete the keys");
  await vi.waitFor(async () => {
    const { structuredContent } = await agent.callTool({ name: "get_wallet", arguments: {} });
    expect(structuredContent).toMatchObject({ state: "unconfigured", address: null });
  }, slowly);
  await texts();
  const { home, others } = places();
  expect([...home.found, ...others.found]).toEqual([]);
});

it("shows no key in a window, an answer to the agent or its own output", async () => {
  await stopApp();
  evidence["windows"] = { texts: shown.size, found: search([...shown].join("\n"), needles()) };
  evidence["agent"] = { answers: answers.length, found: search(answers.join("\n"), needles()) };
  evidence["output"] = { characters: output.length, found: search(output, needles()) };
  // Windows locks some files of the page while it is open. Its processes end a moment after the app.
  await vi.waitFor(() => {
    const { home } = places();
    evidence["filesAfterTheEnd"] = summary(home);
    expect(home.found).toEqual([]);
    expect(home.unreadable).toEqual([]);
  }, slowly);
  expect(output).toContain("TEST BUILD FOR MADE-UP KEYS");
  expect(answers.join("\n")).toContain(buyer);
  expect(evidence).toMatchObject({
    windows: { found: [] },
    agent: { found: [] },
    output: { found: [] },
  });
});

it("puts no key into the arguments of a process", () => {
  const seen = endWatch?.();
  endWatch = undefined;
  evidence["processes"] = seen;
  expect(seen?.sawCoinbase).toBe(true);
  expect(seen?.inArguments).toEqual([]);
  // Known and put off: the Coinbase CLI gets its keys this way. Nothing else may.
  if (process.platform !== "win32") expect(seen?.inEnvironment).toEqual(["Coinbase CLI"]);
});

it.runIf(isLinux)(
  "no process of the app writes a key anywhere, also not for a moment",
  async () => {
    const all = await Promise.all(traces.map((trace) => searchTraffic(trace, needles())));
    evidence["writes"] = all;
    expect(all[0]?.sawImport).toBe(true);
    // The stand-in writes its key to stderr, so the trace would show another one too.
    expect(all[0]?.byCoinbase).not.toEqual([]);
    expect(all.flatMap(({ byOthers }) => byOthers)).toEqual([]);
  },
);

it.skipIf(isLinux)("the log of the system has no key", () => {
  const start = new Date(begin);
  const local = new Date(begin - start.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  const [command, ...args] =
    process.platform === "darwin"
      ? [
          "log",
          "show",
          "--info",
          "--debug",
          "--start",
          local,
          "--predicate",
          'process CONTAINS "youknow" OR process CONTAINS "node" OR process CONTAINS "WebKit"',
        ]
      : [
          "powershell",
          "-NoProfile",
          "-Command",
          `foreach ($log in 'Application','System','Windows PowerShell') { Get-WinEvent -ErrorAction SilentlyContinue -FilterHashtable @{ LogName = $log; StartTime = [DateTime]'${local}' } | ForEach-Object { $_.ToXml() } }`,
        ];
  const log = execFileSync(command ?? "", args, { maxBuffer: 1 << 30 });
  evidence["systemLog"] = { bytes: log.length, found: search(log, needles()) };
  if (process.platform === "darwin") expect(log.length).toBeGreaterThan(1000);
  expect(search(log, needles())).toEqual([]);
});
