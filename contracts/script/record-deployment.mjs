// Adds the market that Deploy.s.sol has just deployed to shared/src/deployments.json and makes it the current one.
//   ORGANIZER=0x... RELAYER=0x... node script/record-deployment.mjs --rpc-url https://sepolia.base.org
//
// The addresses come from Foundry's record of the broadcast. Before anything is written, the contracts are read back
// from the network: a rehearsal on a local fork leaves a record that looks the same as a real one.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const CHAIN_ID = 84532;
const values = readOptions();
const rpcUrl = values["rpc-url"] ?? fail("Name the network: --rpc-url https://sepolia.base.org");
const recordPath =
  values.record ?? new URL(`../broadcast/Deploy.s.sol/${CHAIN_ID}/run-latest.json`, import.meta.url);
const deploymentsPath = values.out ?? new URL("../../shared/src/deployments.json", import.meta.url);
const organizer = addressFromEnv("ORGANIZER");
const relayer = addressFromEnv("RELAYER");

const record = JSON.parse(readFileSync(recordPath, "utf8"));
if (record.chain !== CHAIN_ID) fail(`The record is for chain ${record.chain}, not ${CHAIN_ID}`);
const actualChain = cast(/^\d+$/, "chain-id");
if (actualChain !== String(CHAIN_ID)) fail(`The network is chain ${actualChain}, expected ${CHAIN_ID}`);
const source = created("PythPriceSource");
const market = created("YouKnowMarket");
const [usdc] = market.args.map((arg) => arg.toLowerCase());

const expected = { organizer, relayer, usdc, priceSource: source.address };
for (const [name, address] of Object.entries(expected)) {
  const actual = cast(/^0x[0-9a-fA-F]{40}$/, "call", market.address, `${name}()(address)`).toLowerCase();
  if (actual !== address) fail(`${name}() of ${market.address} is ${actual}, expected ${address}`);
}

const file = JSON.parse(readFileSync(deploymentsPath, "utf8"));
if (file.deployments.some((deployment) => deployment.market.toLowerCase() === market.address)) {
  fail(`${market.address} is already in the list`);
}
// Older deployments stay in the list: their rounds still have to finish.
file.deployments.push({
  chainId: CHAIN_ID,
  market: market.address,
  abi: newestAbi(),
  deployBlock: market.block,
  usdc,
  priceSource: source.address,
});
file.current = market.address;
writeFileSync(deploymentsPath, `${JSON.stringify(file, null, "\t")}\n`);
console.log(`${market.address}, block ${market.block}, is now the current deployment`);

function created(name) {
  const found = record.transactions.filter((tx) => tx.transactionType === "CREATE" && tx.contractName === name);
  if (found.length !== 1) fail(`The record has ${found.length} deployments of ${name}, expected one`);
  const [tx] = found;
  const address = tx.contractAddress.toLowerCase();
  // Not the receipt in the record: after a chain reorganization the same transaction can be in another block.
  const receipt = parseJson(cast(/^(\{.*\}|null)$/s, "rpc", "eth_getTransactionReceipt", tx.hash));
  if (receipt?.status !== "0x1") fail(`The deployment of ${name} is not confirmed on the network`);
  if (String(receipt.contractAddress).toLowerCase() !== address) {
    fail(`The transaction of ${name} created another contract than ${address}`);
  }
  const block = /^0x[0-9a-f]+$/i.test(receipt.blockNumber) ? Number(receipt.blockNumber) : 0;
  if (!Number.isSafeInteger(block) || block === 0) fail(`The receipt of ${name} has no block number`);
  return { address, block, args: tx.arguments };
}

/** The version that shared/scripts/abi.mjs keeps equal to the contract: CI checks that. */
function newestAbi() {
  const files = readdirSync(new URL("../../shared/src/abi/", import.meta.url));
  return Math.max(...files.map((name) => Number(/^you-know-market-(\d+)\.ts$/.exec(name)?.[1] ?? 0)));
}

function addressFromEnv(name) {
  const value = process.env[name] ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) fail(`${name} is not an address`);
  return value.toLowerCase();
}

/**
 * Runs cast and returns its answer, which must match the pattern. Errors never show the URL, the options or the answer:
 * the URL of a node often holds a key.
 */
function cast(pattern, ...args) {
  let answer;
  try {
    answer = execFileSync("cast", [...args, "--rpc-url", rpcUrl], { encoding: "utf8", stdio: "pipe" }).trim();
  } catch {
    return fail(`cast ${args.join(" ")} failed. Is the node reachable, and is the market on its network?`);
  }
  return pattern.test(answer) ? answer : fail(`cast ${args.join(" ")} gave an unexpected answer`);
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return fail("The node's answer is not JSON");
  }
}

function readOptions() {
  const option = { type: "string" };
  try {
    return parseArgs({ options: { "rpc-url": option, record: option, out: option } }).values;
  } catch {
    return fail("Unknown option. Use: --rpc-url <url> [--record <file>] [--out <file>]");
  }
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
