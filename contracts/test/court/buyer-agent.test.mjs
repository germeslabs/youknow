// Checks the rules around the model in script/court/buyer-agent.mjs: node --test test/court/buyer-agent.test.mjs
// The model is not called: its answers are written here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ACCEPT, ASK, DISPUTE, decide, evidenceFile, plain, sourceLinks } from "../../script/court/buyer-agent.mjs";

const sources = [
  { url: "https://prices.example.com/start", text: "[[1000,1,3,2.5]]" },
  { url: "https://prices.example.com/end", text: "[[2000,1,3,2.1]]" },
];
const verdict = {
  answer: "No",
  facts: [
    { source: 1, quote: "[1000,1,3,2.5]" },
    { source: 2, quote: "[2000,1,3,2.1]" },
  ],
  title: "Prices",
  explanation: "The price fell from 2.5 to 2.1.",
};

test("a dispute is opened only against the other answer", () => {
  assert.equal(decide(verdict, sources, true).code, DISPUTE);
  assert.equal(decide(verdict, sources, false).code, ACCEPT);
  assert.equal(decide({ ...verdict, answer: "Yes" }, sources, false).code, DISPUTE);
});

test("a person decides when the answer is unclear or not backed by the sources", () => {
  assert.equal(decide({ ...verdict, answer: "Unclear" }, sources, true).code, ASK);
  assert.equal(decide({ ...verdict, facts: [] }, sources, true).code, ASK);
  for (const fact of [
    { source: 1, quote: "[1000,1,3,9.9]" }, // Not in the source.
    { source: 1, quote: "[2000,1,3,2.1]" }, // In another source.
    { source: 1, quote: " " },
    { source: 1, quote: "1000" }, // Too short to show what it belongs to.
    { source: 0, quote: "[1000,1,3,2.5]" },
    { source: 9, quote: "[1000,1,3,2.5]" },
  ]) {
    assert.equal(decide({ ...verdict, facts: [...verdict.facts, fact] }, sources, true).code, ASK, JSON.stringify(fact));
  }
});

test("a source that was not read leaves the decision to a person", () => {
  const down = { url: "https://prices.example.com/down", error: "status 503" };
  for (const list of [[], [...sources, down], [sources[0], down], [...sources, { url: down.url, text: "" }]]) {
    assert.equal(decide({ ...verdict, facts: [verdict.facts[0]] }, list, true).code, ASK);
    assert.equal(decide({ ...verdict, facts: [verdict.facts[0]] }, list, false).code, ASK);
  }
});

test("text of the model cannot break the evidence file or the terminal", () => {
  const { description } = evidenceFile({ ...verdict, explanation: "2.1 < 2.5. Yes needs end > start\u001b[2J" }, sources, true);
  assert.ok(!/[<>\u001b]/.test(description));
  assert.equal(plain("a\u001b[2Jb\r\nc"), "a [2Jb \nc");
});

test("only public https links are read from a question", () => {
  const text = `Start: https://prices.example.com/a?x=1&t=12:00:00Z.
    Again (https://prices.example.com/a?x=1&t=12:00:00Z) and https://prices.example.com/b, http://prices.example.com/c
    https://localhost/a https://127.0.0.1/a https://[::1]/a https://10.0.0.1/a https://2130706433/a https://router.local/a
    https://db.internal/a https://user:pass@prices.example.com/a https://prices.example.com:8443/a ipfs://Qm/a`;
  const { links, skipped } = sourceLinks(text);
  assert.deepEqual(links, ["https://prices.example.com/a?x=1&t=12:00:00Z", "https://prices.example.com/b"]);
  assert.equal(skipped.length, 11);
  assert.ok(skipped.includes("https://prices.example.com:8443/a") && skipped.includes("http://prices.example.com/c"));
});

test("a source is never cut or dropped silently", () => {
  const found = (text) => sourceLinks(text);
  assert.deepEqual(found("(see https://a.example.com/Mercury_(planet)), then https://a.example.com/b)."), {
    links: ["https://a.example.com/Mercury_(planet)", "https://a.example.com/b"],
    skipped: [],
  });
  assert.deepEqual(found("Start: www.example.com, end: api.example.com/end"), { links: [], skipped: ["www.example.com", "api.example.com/end"] });
  assert.deepEqual(found("api.example.com:8443/end or api.example.com?x=1").skipped, ["api.example.com:8443/end", "api.example.com?x=1"]);
  const [a, b] = ["https://a.example.com/a", "https://a.example.com/b"];
  for (const text of [`[a](${a})[b](${b})`, `[${a}](${a}) and (${b})`, `| ${a} | ${b} |`, `"${a}", \`${b}\``, `(a: ${a}; b: ${b}).`, `**${a}**, ${b}.`]) {
    assert.deepEqual(found(text), { links: [a, b], skipped: [] }, text);
  }
  const unclear = [
    ...[`${a},${b}`, `${a},www.example.com/end`, `${a};example.com/end`, `${a}|${b}`, `${a}|ETH`, `${a}?ids[]=1`, `${a}?q={"end":2}`],
    ...[`${a})tail`, `${a}).json`, `${a}'s`, `${a}?x=1&amp;y=2`, `${a}?x=1&\nend=2`, `${a}...`, `${a}。`, `${a}\u200b`, `${a}/й`],
    ...[`${a}?ids=BTC,\nETH`, `${a}?ids=BTC, ETH`, `${a}?t=BTC| ETH`, `${a}?ids=BTC\n,ETH`, `${a}?ids=BTC\n|ETH`, `${a}?x=1\n&y=2`, `${a}&gt;`, `${a}!`],
    ...[`${a},10.0.0.1/y`, `${a},localhost/y`, `${a},/ipfs/Qm1`, `${a},b.xn--p1ai/y`, `${a}&example.com/y`, `${a}+example.com/y`],
    ...["https://пример.рф:1/a", "пример.рф/end", "example[.]com/end", "myhost:3000/a", "api.exa\u200bmple.com"],
    ...["2001:db8::1", "2001:db8:0:0:0:0:0:1"],
  ];
  for (const text of unclear) {
    assert.equal(found(text).links.length, 0, text);
    assert.ok(found(text).skipped.length > 0, text);
  }
  const query = `${a}?ids=bitcoin,ethereum&min=1.5&at=2026-12-26T12:00:00Z`;
  assert.deepEqual(found(`Prices: ${query}\nThe end.`), { links: [query], skipped: [] });
  assert.deepEqual(found("End: api.example.org. Or api.example.com, 10.0.0.1 and localhost:3000/end").skipped, [
    "api.example.org",
    "api.example.com",
    "10.0.0.1",
    "localhost:3000/end",
  ]);
  assert.deepEqual(found("The seller, e.g. a shop, i.e. one side, sold 1.5 USDC and/or ETH/USD at 12:00 a.m. for $1,572.10, by [12:00:00]."), {
    links: [],
    skipped: [],
  });
});

test("the evidence names both answers and quotes every used source", () => {
  const { name, description } = evidenceFile(verdict, sources, true);
  assert.equal(name, "Prices");
  assert.match(description, /The correct answer is No\. The seller stated Yes\./);
  for (const { source, quote } of verdict.facts) {
    assert.ok(description.includes(`${sources[source - 1].url}\n  ${quote}`));
  }
});

// The whole program with a stub chain, stub sources and a stub model. Nothing leaves this computer.
const agent = fileURLToPath(new URL("../../script/court/buyer-agent.mjs", import.meta.url));
const uploader = fileURLToPath(new URL("../../script/court/upload.mjs", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "buyer-agent-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const MARKET = `0x${"11".repeat(20)}`;
const ANSWERED_AT = 1000;
const WINDOW = 900;
const file = (name, content, mode = 0o644) => {
  writeFileSync(join(folder, name), content, { mode });
  return join(folder, name);
};
file(
  "cast",
  `#!/usr/bin/env node
const fs = require("node:fs");
const state = JSON.parse(fs.readFileSync(${JSON.stringify(join(folder, "state.json"))}));
const [command, , signature = ""] = process.argv.slice(2);
if (command === "block") console.log(state.now);
else if (signature.startsWith("getDeal")) {
  const deal = Array(19).fill(0);
  Object.assign(deal, { 1: "0x${"22".repeat(20)}", 2: 4, 7: true, 11: ${ANSWERED_AT}, 17: "/ipfs/Qm1" });
  console.log(JSON.stringify([deal]));
} else if (signature.startsWith("payouts")) console.log(JSON.stringify([state.now >= ${ANSWERED_AT + WINDOW}, "0", "0", "0", "0"]));
else {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, state.windowTakes);
  console.log("[${WINDOW}]");
}
`,
  0o755,
);
// The stub model takes as long as state.modelTakes says, by the clock of the stub chain.
file(
  "claude",
  `#!/usr/bin/env node
const fs = require("node:fs");
const path = ${JSON.stringify(join(folder, "state.json"))};
const state = JSON.parse(fs.readFileSync(path));
fs.writeFileSync(path, JSON.stringify({ ...state, now: state.now + state.modelTakes }));
fs.writeFileSync(${JSON.stringify(join(folder, "called"))}, "");
console.log(JSON.stringify({ structured_output: ${JSON.stringify(verdict)} }));
`,
  0o755,
);
const preload = file(
  "fetch.mjs",
  `import { readFileSync } from "node:fs";
const pages = JSON.parse(readFileSync(${JSON.stringify(join(folder, "pages.json"))}));
globalThis.fetch = async (url) => {
  const page = pages[url.split("#")[0]];
  return new Response(page ?? "", { status: page === undefined ? 404 : 200 });
};
`,
);

function run({ now, modelTakes = 0, windowTakes = 0, replay = "", end = sources[1].url, sourcesText = `Start: ${sources[0].url} End: ${end}` }, ...args) {
  rmSync(join(folder, "called"), { force: true });
  file("state.json", JSON.stringify({ now, modelTakes, windowTakes }));
  const question = {
    title: "Prices",
    question: "Was the price higher at the end?",
    description: `Yes if the price at the end is higher than the price at the start. Otherwise the answer is No. ${sourcesText}`,
    rulingOptions: { type: "single-select", titles: ["Yes", "No"], descriptions: ["Higher", "Not higher"] },
  };
  file(
    "pages.json",
    JSON.stringify({
      "https://cdn.kleros.link/ipfs/Qm1": JSON.stringify(question),
      ...Object.fromEntries(sources.map(({ url, text }) => [url, text])),
    }),
  );
  const result = spawnSync(process.execPath, [agent, ...args], {
    encoding: "utf8",
    env: {
      PATH: `${folder}${delimiter}${process.env.PATH}`,
      HOME: folder,
      CLAUDE_BIN: join(folder, "claude"),
      NODE_OPTIONS: `--import ${pathToFileURL(preload)}`,
      REPLAY: replay,
    },
  });
  return { code: result.status, text: result.stdout + result.stderr, modelCalled: existsSync(join(folder, "called")) };
}
const check = (options) => run(options, MARKET, "1", "http://rpc", join(folder, "evidence.json"));

test("the window is counted by the chain and is found closed after a slow model", () => {
  const slow = check({ now: ANSWERED_AT + WINDOW - 30, modelTakes: 45 });
  assert.equal(slow.code, DISPUTE, slow.text);
  assert.match(slow.text, /Time left to dispute: 0 min 30 s/);
  assert.ok(existsSync(join(folder, "evidence.json")));
  const late = run({ now: ANSWERED_AT + WINDOW - 30 + 45 }, "pay-before", MARKET, "1", "http://rpc");
  assert.equal(late.code, 1);
  assert.match(late.text, /window is closed/);
});

test("a slow network does not move the time after which nothing is paid", () => {
  const start = Math.floor(Date.now() / 1000);
  // 122 seconds are left and 120 are reserved, so a payment is allowed for 2 seconds from the start.
  const { code, text } = run({ now: ANSWERED_AT + WINDOW - 122, windowTakes: 1500 }, "pay-before", MARKET, "1", "http://rpc");
  assert.equal(code, 0, text);
  assert.ok(Number(text) >= start + 2 && Number(text) <= start + 3, `${text} for ${start}`);
  const { stdout, stderr } = confirmUpload({ signerTakes: 2500, payBefore: Number(text) });
  assert.match(stderr, /nothing was paid/);
  assert.doesNotMatch(stdout, /PAID/);
});

test("an upload is not paid when too little time is left", () => {
  const evidence = file("late.json", JSON.stringify({ name: "a", description: "b" }));
  const result = spawnSync(process.execPath, [uploader, evidence, MARKET, "false"], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, PAY_BEFORE: String(Math.floor(Date.now() / 1000)) },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /nothing was paid/);
});

/** Confirms an upload with a stub gateway and a stub signer that take the given times. */
function confirmUpload({ gatewayTakes = 0, signerTakes = 0, payBefore = Date.now() / 1000 + 2.5 }) {
  const evidence = file("late.json", JSON.stringify({ name: "a", description: "b" }));
  const gateway = file(
    "gateway.mjs",
    `globalThis.fetch = async (url, options) => {
  if (options.headers["X-PAYMENT"]) {
    console.log("PAID");
    return new Response(JSON.stringify({ cids: ["/ipfs/Qm2"] }));
  }
  await new Promise((resolve) => setTimeout(resolve, ${gatewayTakes}));
  return new Response(JSON.stringify({ accepts: [{ scheme: "exact", network: "base",
    asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", maxAmountRequired: "10000", payTo: "${MARKET}" }] }), { status: 402 });
};
`,
  );
  const signer = file("signer.js", `setTimeout(() => console.log("SIGNATURE 0x${"0".repeat(130)}"), ${signerTakes});`);
  return spawnSync(process.execPath, [uploader, evidence, MARKET, process.execPath, signer], {
    encoding: "utf8",
    input: "yes\n",
    env: {
      PATH: process.env.PATH,
      PAY_BEFORE: String(payBefore),
      NODE_OPTIONS: `--import ${pathToFileURL(gateway)}`,
    },
  });
}

test("an upload is paid in time, but not after a slow confirmation or a slow signature", () => {
  const inTime = confirmUpload({ payBefore: Date.now() / 1000 + 60 });
  assert.match(inTime.stdout, /PAID\n\/ipfs\/Qm2/, inTime.stderr);
  for (const late of [{ gatewayTakes: 3000 }, { signerTakes: 3000 }]) {
    const { stdout, stderr } = confirmUpload(late);
    assert.match(stderr, /Real money on Base/);
    assert.match(stderr, /nothing was paid/);
    assert.doesNotMatch(stdout, /PAID/);
  }
});

test("a person decides before the model is asked when one of the links is not supported", () => {
  for (const end of [
    "https://prices.example.com:8443/end",
    "api.example.org",
    "www.пример.рф",
    "[2001:db8::1]/end",
    "/ipfs/QmRHfBmhq86XEqV98qowzdEa4EvZjEiWuv2Lq3UiBH73FQ/end",
  ]) {
    const result = check({ now: ANSWERED_AT + 1, end });
    assert.equal(result.code, ASK, result.text);
    assert.ok(result.text.includes(`does not open these links: ${end}\n`), result.text);
    assert.equal(result.modelCalled, false);
  }
});

test("links next to each other are separate sources", () => {
  const [start, end] = sources.map(({ url }) => url);
  const both = check({ now: ANSWERED_AT + 1, sourcesText: `Compare [start](${start}#row1),[end](${end})` });
  assert.equal(both.code, DISPUTE, both.text);
  assert.match(both.text, /Source 2: https:\/\/prices\.example\.com\/end\n/);
  const mixed = check({ now: ANSWERED_AT + 1, sourcesText: `Compare [start](${start}),[end](${end.replace("https", "http")})` });
  assert.equal(mixed.code, ASK, mixed.text);
  assert.equal(mixed.modelCalled, false);
});

test("a replay needs a final deal, a real check needs an open window", () => {
  const before = ANSWERED_AT + WINDOW - 1;
  const atDeadline = ANSWERED_AT + WINDOW;
  assert.match(check({ now: before, replay: "yes" }).text, /not final yet/);
  assert.equal(check({ now: atDeadline, replay: "yes" }).code, DISPUTE);
  assert.equal(check({ now: atDeadline, replay: "no" }).code, ACCEPT);
  assert.equal(check({ now: before }).code, DISPUTE);
  assert.match(check({ now: atDeadline }).text, /window is closed/);
});
