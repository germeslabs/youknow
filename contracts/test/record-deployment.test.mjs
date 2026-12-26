// Runs script/record-deployment.mjs with a stand-in for `cast`: node --test test/record-deployment.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../script/record-deployment.mjs", import.meta.url));
const address = (digit) => `0x${digit.repeat(40)}`;
const [ORGANIZER, RELAYER, USDC, SOURCE, MARKET] = ["1", "2", "3", "a", "b"].map(address);
const EMPTY = { current: null, deployments: [] };
const SECRET = "marker-of-a-key";

let folder;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "record-deployment-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

/** What the network answers. The record always says block 105. */
const network = (changes = {}) => ({
  "chain-id": "84532",
  "organizer()(address)": ORGANIZER,
  "relayer()(address)": RELAYER,
  "usdc()(address)": USDC,
  "priceSource()(address)": SOURCE,
  "0xsource": JSON.stringify({ status: "0x1", contractAddress: SOURCE, blockNumber: "0x64" }),
  "0xmarket": JSON.stringify({ status: "0x1", contractAddress: MARKET, blockNumber: "0x64" }),
  ...changes,
});

function run(answers, list = EMPTY, urlOption = ["--rpc-url"]) {
  const write = (name, content) => {
    writeFileSync(join(folder, name), content);
    return join(folder, name);
  };
  const deployed = (contractName, hash, contractAddress, args) => ({
    tx: { transactionType: "CREATE", contractName, hash, contractAddress, arguments: args },
    receipt: { transactionHash: hash, status: "0x1", blockNumber: "0x69" },
  });
  const all = [
    deployed("PythPriceSource", "0xsource", SOURCE, [address("4"), "60"]),
    deployed("YouKnowMarket", "0xmarket", MARKET, [USDC, SOURCE, RELAYER]),
  ];
  const record = { chain: 84532, transactions: all.map(({ tx }) => tx), receipts: all.map(({ receipt }) => receipt) };
  // Finds its answer by any of its arguments. Without one it fails as cast does, with the URL in the error.
  const cast = `#!${process.execPath}
const answer = process.argv.map((arg) => (${JSON.stringify(answers)})[arg]).find((found) => found !== undefined);
if (answer === undefined) { console.error("error sending request for " + process.argv.at(-1)); process.exit(1); }
console.log(answer);`;
  chmodSync(write("cast", cast), 0o755);
  const out = write("deployments.json", JSON.stringify(list));
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [script, ...urlOption, `https://node.example/${SECRET}`, "--record", write("record.json", JSON.stringify(record)), "--out", out],
    { encoding: "utf8", env: { ...process.env, PATH: `${folder}${delimiter}${process.env.PATH}`, ORGANIZER, RELAYER } },
  );
  return { status, output: stdout + stderr, list: JSON.parse(readFileSync(out, "utf8")) };
}

test("records the deployment with the block of the network, not of the local record", () => {
  const { status, output, list } = run(network());
  assert.equal(status, 0, output);
  assert.equal(list.current, MARKET);
  const row = { chainId: 84532, market: MARKET, abi: 1, deployBlock: 100, usdc: USDC, priceSource: SOURCE };
  assert.deepEqual(list.deployments, [row]);
});

const receipt = (changes) =>
  JSON.stringify({ status: "0x1", contractAddress: MARKET, blockNumber: "0x64", ...changes });
for (const [name, changes, reason] of [
  ["a receipt that the network does not have", { "0xmarket": "null" }, /not confirmed/],
  ["a failed deployment", { "0xmarket": receipt({ status: "0x0" }) }, /not confirmed/],
  ["a transaction that created another contract", { "0xmarket": receipt({ contractAddress: address("c") }) }, /created another contract/],
  ["a receipt without a block", { "0xmarket": receipt({ blockNumber: null }) }, /has no block number/],
  ["a receipt with a broken block", { "0xmarket": receipt({ blockNumber: "zz" }) }, /has no block number/],
  ["a failed price source", { "0xsource": receipt({ status: "0x0" }) }, /PythPriceSource is not confirmed/],
  ["an answer that is not JSON", { "0xmarket": `{ ${SECRET} }` }, /not JSON/],
  ["a page instead of a receipt", { "0xmarket": `<p>${SECRET}</p>` }, /unexpected answer/],
  ["a page instead of a chain id", { "chain-id": SECRET }, /unexpected answer/],
  ["a page instead of an address", { "organizer()(address)": SECRET }, /unexpected answer/],
  ["another USDC", { "usdc()(address)": address("c") }, /^usdc\(\)/],
  ["another price source", { "priceSource()(address)": address("c") }, /^priceSource\(\)/],
  ["another organizer", { "organizer()(address)": address("c") }, /^organizer\(\)/],
  ["another relayer", { "relayer()(address)": address("c") }, /^relayer\(\)/],
  ["another chain", { "chain-id": "1" }, /chain 1, expected 84532/],
  ["a node that does not answer", { "chain-id": undefined }, /cast chain-id failed/],
]) {
  test(`writes nothing and does not show the URL of the node: ${name}`, () => {
    const { status, output, list } = run(network(changes));
    assert.equal(status, 1);
    assert.match(output, reason);
    assert.deepEqual(list, EMPTY);
    assert.ok(!output.includes(SECRET), output);
  });
}

test("rejects a market that is in the list in another letter case", () => {
  const before = { current: MARKET, deployments: [{ market: `0x${"B".repeat(40)}` }] };
  const { status, output, list } = run(network(), before);
  assert.equal(status, 1);
  assert.match(output, /already in the list/);
  assert.deepEqual(list, before);
});

for (const urlOption of [[], ["--rpc-url", "http://localhost"], ["--rpc"]]) {
  test(`does not show a URL given in a wrong way: ${urlOption.join(" ") || "without the option"}`, () => {
    const { status, output, list } = run(network(), EMPTY, urlOption);
    assert.equal(status, 1);
    assert.match(output, /Unknown option/);
    assert.deepEqual(list, EMPTY);
    assert.ok(!output.includes(SECRET), output);
  });
}
