// Runs script/court/deal.sh on local Anvil nodes with disposable wallets: node --test test/court/deal.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const contracts = fileURLToPath(new URL("../..", import.meta.url));
const script = join(contracts, "script/court/deal.sh");
const PATH = `${process.env.PATH}${delimiter}${join(homedir(), ".foundry/bin")}`;
const GNOSIS_USDC = "0x2a22f9c3b484c3629090FeED35F17Ff8F88f76F0";
const GNOSIS_COURT = "0x9C1dA9A04925bDfDedf0f6421bC7EEa8305F9002";
const GNOSIS_COURT_CODE = "0x87E1bfEB31Ac4FA857a08471847122ec338F3cF2";
const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const COLLATERAL = 1_600_000n;
const PRICE = 1_000_000n;

const folder = mkdtempSync(join(tmpdir(), "court-deal-"));
const nodes = [];
const file = (name, content) => {
  writeFileSync(join(folder, name), content);
  return join(folder, name);
};
const tool = (name, ...args) =>
  execFileSync(name, args, { cwd: contracts, encoding: "utf8", env: { ...process.env, PATH } }).trim();

function newWallet() {
  const key = `0x${randomBytes(32).toString("hex")}`;
  return { key, address: tool("cast", "wallet", "address", key) };
}
const [seller, buyer, otherBuyer] = [newWallet(), newWallet(), newWallet()];

/** A wallet file. A wallet without `key` has only its address in it. */
function walletFile(name, sellerWallet, buyerWallet) {
  const lines = Object.entries({ SELLER: sellerWallet, BUYER: buyerWallet }).flatMap(([role, { address, key }]) => [
    `${role}_ADDRESS=${address}`,
    ...(key ? [`${role}_PRIVATE_KEY=${key}`] : []),
  ]);
  return file(name, `${lines.join("\n")}\n`);
}
const bothWallets = walletFile("both.env", seller, buyer);
const onlySeller = walletFile("only-seller.env", seller, { address: buyer.address });
const onlyBuyer = walletFile("only-buyer.env", { address: seller.address }, buyer);
const switchedBuyer = walletFile("switched.env", seller, otherBuyer);

async function startNode(chain) {
  // A file, not a pipe: nobody reads a pipe during the synchronous calls below, and a full one stops the node.
  const log = join(folder, `anvil-${chain}.log`);
  const out = openSync(log, "w");
  const child = spawn("anvil", ["--chain-id", String(chain), "--port", "0"], {
    env: { ...process.env, PATH },
    stdio: ["ignore", out, out],
  });
  closeSync(out);
  nodes.push(child);
  let port;
  for (let tries = 0; !port; ++tries) {
    if (tries === 200 || child.exitCode !== null) throw new Error(`anvil did not start: ${readFileSync(log, "utf8")}`);
    await sleep(50);
    port = /Listening on 127\.0\.0\.1:(\d+)/.exec(readFileSync(log, "utf8"))?.[1];
  }
  const url = `http://127.0.0.1:${port}`;
  const rpc = (method, ...params) => tool("cast", "rpc", "--rpc-url", url, method, ...params);
  for (const { address } of [seller, buyer, otherBuyer]) rpc("anvil_setBalance", address, "0x56bc75e2d63100000");
  return {
    url,
    rpc,
    nonce: ({ address }) => Number(tool("cast", "nonce", address, "--rpc-url", url)),
    balance: ({ address }) => BigInt(tool("cast", "balance", address, "--rpc-url", url)),
  };
}

function deal(network, node, state, args, { env = bothWallets, input = "", ...extra } = {}) {
  const result = spawnSync("bash", [script, network, ...args], {
    encoding: "utf8",
    input,
    // forge waits for a receipt without a limit, so a step that sends by mistake would hang the test.
    timeout: 30_000,
    env: {
      ...process.env,
      PATH,
      RPC_URL: node.url,
      ENV_FILE: env,
      STATE_FILE: state,
      // The records of real deals stay as they are.
      FOUNDRY_BROADCAST: join(folder, "broadcast"),
      ...extra,
    },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}
const saved = (state, name) => new RegExp(`^${name}=(.*)$`, "m").exec(readFileSync(state, "utf8"))?.[1];

let chiado;
const chiadoState = join(folder, "chiado.state");
const run = (args, options) => {
  const { status, output } = deal("chiado", chiado, chiadoState, args, options);
  assert.equal(status, 0, output);
  return output;
};
const usdcOf = ({ address }) =>
  BigInt(
    tool("cast", "call", saved(chiadoState, "USDC"), "balanceOf(address)(uint256)", address, "--rpc-url", chiado.url).split(" ")[0],
  );
const offer = (question) => run(["offer", question, "8000", "1", "3", "5"]);

before(async () => {
  tool("forge", "build", "--quiet");
  chiado = await startNode(10200);
  run(["practice"]);
  run(["deploy"]);
});
after(() => {
  for (const node of nodes) node.kill();
  rmSync(folder, { recursive: true });
});

test("the seller gets the deposits of a cancelled offer back without the buyer's key", () => {
  offer("/ipfs/cancel");
  run(["cancel"]);
  const buyerNonce = chiado.nonce(buyer);
  const sellerNonce = chiado.nonce(seller);
  const usdc = usdcOf(seller);

  const preview = run(["claim", "seller", "usdc"], { env: onlySeller });
  assert.match(preview, /^deal 1$/m);
  assert.ok(preview.includes(`seller ${seller.address} gets now: ${COLLATERAL} USDC units and 0 wei`), preview);
  assert.equal(usdcOf(seller) - usdc, COLLATERAL);
  const status = run(["status"], { env: onlySeller });
  assert.ok(status.includes(`seller ${seller.address}: ${COLLATERAL} USDC units, paid: true`), status);
  assert.match(status, /seller 0x\w+: [1-9]\d* wei, paid: false/);

  const xdai = chiado.balance(seller);
  run(["claim", "seller", "xdai"], { env: onlySeller });
  assert.ok(chiado.balance(seller) > xdai);
  assert.match(run(["status"]), /seller 0x\w+: [1-9]\d* wei, paid: true/);
  assert.equal(chiado.nonce(seller), sellerNonce + 2);
  assert.equal(chiado.nonce(buyer), buyerNonce);
});

// [arguments, wallet file, who signs]
for (const [args, env, signer] of [
  [["seller"], bothWallets, seller],
  [["seller"], onlyBuyer, buyer],
  [[], onlySeller, seller],
  [[], bothWallets, buyer],
]) {
  const keys = { [bothWallets]: "both keys", [onlySeller]: "the seller's key", [onlyBuyer]: "the buyer's key" }[env];
  test(`"${["claim", ...args].join(" ")}" with ${keys} is signed by the ${signer === seller ? "seller" : "buyer"}`, () => {
    offer("/ipfs/signer");
    run(["cancel"]);
    const nonces = [chiado.nonce(seller), chiado.nonce(buyer)];
    const usdc = usdcOf(seller);
    const output = run(["claim", ...args], { env });
    assert.ok(output.includes(`Signed by the configured ${signer === seller ? "seller" : "buyer"}: ${signer.address}`), output);
    // The deposits are USDC and xDAI, so two transactions, both from one wallet.
    assert.deepEqual(
      [chiado.nonce(seller), chiado.nonce(buyer)],
      signer === seller ? [nonces[0] + 2, nonces[1]] : [nonces[0], nonces[1] + 2],
    );
    assert.equal(usdcOf(seller) - usdc, COLLATERAL);
  });
}

test("a claim waits for the pending transaction of the wallet that signs it", () => {
  offer("/ipfs/pending");
  run(["cancel"]);
  chiado.rpc("evm_setAutomine", "false");
  try {
    tool("cast", "send", "--async", "--private-key", seller.key, "--rpc-url", chiado.url, seller.address);
    const { status, output } = deal("chiado", chiado, chiadoState, ["claim", "seller"]);
    assert.equal(status, 1);
    assert.ok(output.includes(`${seller.address} has a transaction that is not confirmed yet`), output);
  } finally {
    chiado.rpc("evm_mine");
    chiado.rpc("evm_setAutomine", "true");
  }
  run(["claim", "seller"]);
});

test("status and claim show the participants of the deal after the configured buyer has changed", () => {
  offer("/ipfs/second");
  run(["buy"]);
  const DEAL = /^deal (\d+): Sold/m.exec(run(["status"]))?.[1];
  assert.ok(DEAL);
  chiado.rpc("evm_increaseTime", "3600");
  chiado.rpc("evm_mine");

  const paid = COLLATERAL + PRICE;
  const usdc = usdcOf(buyer);
  // The new wallet signs, and the money still goes to the buyer of the deal.
  const preview = run(["claim", "buyer", "usdc"], { env: switchedBuyer, DEAL });
  assert.ok(preview.includes(`buyer ${buyer.address} gets now: ${paid} USDC units and 0 wei`), preview);
  assert.equal(usdcOf(buyer) - usdc, paid);

  const status = run(["status"], { env: switchedBuyer, DEAL });
  assert.ok(status.includes(`  buyer ${buyer.address}: ${paid} USDC units, paid: true`), status);
  assert.match(status, new RegExp(`^buyer ${buyer.address}: \\d+ wei\\n +USDC units: ${usdc + paid}$`, "m"));
  assert.match(status, new RegExp(`^seller ${seller.address}: `, "m"));
  assert.match(status, new RegExp(`^not in this deal, configured buyer ${otherBuyer.address}: `, "m"));
  assert.doesNotMatch(status, /configured seller/);
  assert.doesNotMatch(run(["status"], { DEAL }), /configured/);
});

test("status refuses a deal that does not exist", () => {
  const { status, output } = deal("chiado", chiado, chiadoState, ["status"], { DEAL: "999" });
  assert.equal(status, 1);
  assert.match(output, /the deal is not found/);
});

test("verify sends only a market of the current version to the explorer", async () => {
  const gnosis = await startNode(100);
  const code = (path) => JSON.parse(readFileSync(join(contracts, "out", path), "utf8")).deployedBytecode.object;
  const word = (value) => `0x${BigInt(value).toString(16).padStart(64, "0")}`;
  gnosis.rpc("anvil_setCode", GNOSIS_USDC, code("MockUSDC.sol/MockUSDC.json"));
  gnosis.rpc("anvil_setCode", GNOSIS_COURT, code("MockKlerosCourt.sol/MockKlerosCourt.json"));
  gnosis.rpc("anvil_setStorageAt", GNOSIS_COURT, IMPLEMENTATION_SLOT, word(GNOSIS_COURT_CODE));

  const state = join(folder, "gnosis.state");
  const deployed = deal("gnosis", gnosis, state, ["deploy"], { input: "yes\n" });
  assert.equal(deployed.status, 0, deployed.output);
  const market = saved(state, "MARKET");

  // Stands in for `forge verify-contract`, so nothing leaves this machine. Everything else is the real forge.
  const calls = join(folder, "verify-calls");
  const real = tool("bash", "-c", "command -v forge");
  const bin = mkdtempSync(join(folder, "bin-"));
  writeFileSync(
    join(bin, "forge"),
    `#!/usr/bin/env bash\nif [ "$1" = verify-contract ]; then echo "$*" >> "${calls}"; else exec "${real}" "$@"; fi\n`,
  );
  chmodSync(join(bin, "forge"), 0o755);
  const stubbed = { PATH: `${bin}${delimiter}${PATH}` };

  // Any contract without the separate claims looks like the earlier version.
  const oldState = file("old.state", `MARKET=${GNOSIS_COURT}\n`);
  const old = deal("gnosis", gnosis, oldState, ["verify"], stubbed);
  assert.equal(old.status, 1);
  assert.match(old.output, /earlier version, use the script from commit dffc409/);
  assert.ok(!existsSync(calls));

  const current = deal("gnosis", gnosis, state, ["verify"], stubbed);
  assert.equal(current.status, 0, current.output);
  const sent = readFileSync(calls, "utf8").trim().split("\n");
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith(`verify-contract ${market} src/court/CourtMarket.sol:CourtMarket`), sent[0]);
  const values = [GNOSIS_USDC, GNOSIS_COURT, 21, 3, 2_000_000, 900, 900, 259_200];
  const encoded = values.map((value) => word(value).slice(2)).join("");
  assert.ok(sent[0].includes(`--constructor-args 0x${encoded} `), sent[0]);
});
