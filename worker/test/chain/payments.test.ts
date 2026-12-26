import { type Deployment, hashForecast } from "@youknow/shared";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import type { Hex } from "viem";
import { generatePrivateKey, type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createLoops } from "#/composition/loops";
import { createChainClient } from "#/platform/chain/client";
import { createLogger } from "#/platform/logging/logger";
import { CHAIN_ID, type LocalChain, organizer, relayer, startLocalChain } from "./local-chain";

const SALT: Hex = `0x${"5a".repeat(32)}`;
const PROBS = [6500];
const PRICE = 1_000_000n;
const COLLATERAL = 1_600_000n;

let local: LocalChain;
let db: SqliteDatabase;
let log: string;
let market: Deployment;
let start: bigint;
let steps: ReturnType<typeof startWorker>;

beforeEach(async () => {
  local = await startLocalChain();
  db = openDatabase();
  log = "";
  const address = (value: string) => value.toLowerCase() as Hex;
  market = {
    chainId: CHAIN_ID,
    market: address(local.market.address),
    abi: 1,
    deployBlock: 1,
    usdc: address(local.usdc.address),
    priceSource: address(local.usdc.address),
  };
  start = (await local.client.getBlock()).timestamp + 600n;
  await send(local.market, "openRound", [
    start,
    3300n,
    [`0x${"11".repeat(32)}`],
    `0x${"00".repeat(32)}`,
    3600n,
    21600n,
  ]);
  steps = startWorker();
}, 20_000);
afterEach(async () => {
  db.close();
  await local.stop();
});

/** The loops as `main.ts` creates them, moved by hand. */
function startWorker() {
  const logger = createLogger({
    stream: {
      write: (line: string) => {
        log += line;
      },
    },
  });
  const loops = createLoops({
    db,
    client: createChainClient(local.url),
    logger,
    deployments: [market],
    current: market,
    configured: [market],
    pythApiKey: undefined,
    sending: { accounts: { organizer, relayer }, market, maxFeePerGas: 100n * 10n ** 9n },
  });
  return async (name: string) => {
    const loop = loops.find((item) => item.name === name);
    if (!loop) throw new Error(`there is no loop ${name}`);
    await loop.step({ holdsLease: () => true });
  };
}

async function send(
  contract: LocalChain["market"],
  functionName: string,
  args: readonly unknown[],
): Promise<void> {
  const hash = await local.client.writeContract({ ...contract, functionName, args });
  const { status } = await local.client.waitForTransactionReceipt({ hash });
  if (status !== "success") throw new Error(`${functionName} reverted`);
}

const read = (contract: LocalChain["market"], functionName: string, args: readonly unknown[]) =>
  local.client.readContract({ ...contract, functionName, args });

const balanceOf = (account: Hex) => read(local.usdc, "balanceOf", [account]);

async function participant(money: bigint): Promise<PrivateKeyAccount> {
  const account = privateKeyToAccount(generatePrivateKey());
  await send(local.usdc, "mint", [account.address, money]);
  return account;
}

type Signed = { from: Hex; validAfter: bigint; validBefore: bigint; nonce: Hex; signature: Hex };

/** What an x402 client signs. */
async function sign(
  account: PrivateKeyAccount,
  value: bigint,
  nonce: Hex = generatePrivateKey(),
): Promise<Signed> {
  const message = {
    from: account.address,
    to: market.market,
    value,
    validAfter: 0n,
    validBefore: start - 5n,
    nonce,
  };
  const signature = await account.signTypedData({
    domain: { name: "USDC", version: "2", chainId: CHAIN_ID, verifyingContract: market.usdc },
    types: {
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message,
  });
  return { ...message, signature };
}

/** The first entry, as its forecast is stored. */
function soldEntry() {
  const row = db.prepare("SELECT seller, commit_hash FROM envelopes").get();
  return { seller: String(row?.seller), commitHash: String(row?.commit_hash) };
}

/** The row that the site adds. */
function queue(id: string, signed: Signed, order: { commitHash: Hex } | { entryId: string }) {
  const isCommit = "commitHash" in order;
  const entry = isCommit ? undefined : soldEntry();
  db.prepare(
    `INSERT INTO payments (id, chain_id, market, kind, round_id, entry_id, commit_hash, price, collateral, from_address,
       valid_after, valid_before, nonce, signature, seller, state, created_at)
     VALUES (?, ?, ?, ?, '1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 1)`,
  ).run(
    id,
    CHAIN_ID,
    market.market,
    isCommit ? "commit" : "buy",
    isCommit ? null : order.entryId,
    isCommit ? order.commitHash : (entry?.commitHash ?? null),
    String(PRICE),
    isCommit ? String(COLLATERAL) : null,
    signed.from.toLowerCase(),
    Number(signed.validAfter),
    Number(signed.validBefore),
    signed.nonce,
    signed.signature,
    entry?.seller ?? null,
  );
}

async function queueEntry(id: string): Promise<PrivateKeyAccount> {
  const seller = await participant(COLLATERAL);
  const from = seller.address.toLowerCase() as Hex;
  const commitHash = hashForecast({ roundId: 1n, seller: from, probs: PROBS, salt: SALT });
  db.prepare("INSERT INTO envelopes VALUES (?, ?, ?, '1', ?, ?, ?, 1)").run(
    CHAIN_ID,
    market.market,
    commitHash,
    from,
    JSON.stringify(PROBS),
    SALT,
  );
  // The seller signs for exactly this commit.
  const nonce = (await read(local.market, "commitNonceOf", [
    1n,
    commitHash,
    PRICE,
    COLLATERAL,
  ])) as Hex;
  queue(id, await sign(seller, COLLATERAL, nonce), { commitHash });
  return seller;
}

const payment = (id: string) => ({
  ...db.prepare("SELECT state, reason, entry_id, tx_hash FROM payments WHERE id = ?").get(id),
});

/** Runs the relayer until the payment has ended. Each step gets a new block, as on a live chain. */
async function relayUntilEnded(id: string): Promise<void> {
  for (let i = 0; i < 30; i++) {
    await steps("relayer");
    if (["done", "failed"].includes(String(payment(id).state))) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
    await local.client.mine({ blocks: 1 });
  }
  throw new Error(`the payment has not ended: ${JSON.stringify(payment(id))}\n${log}`);
}

async function passTo(time: bigint): Promise<void> {
  await local.client.setNextBlockTimestamp({ timestamp: time });
  await local.client.mine({ blocks: 1 });
}

it("turns signed payments into an entry and a purchase, each once", async () => {
  await queueEntry("sale");
  await relayUntilEnded("sale");
  expect(payment("sale")).toMatchObject({ state: "done", entry_id: "1" });

  const buyer = await participant(PRICE);
  queue("purchase", await sign(buyer, PRICE), { entryId: "1" });
  await relayUntilEnded("purchase");
  expect(payment("purchase")).toMatchObject({ state: "done", reason: null, entry_id: "1" });

  await steps("relayer");
  expect(await balanceOf(buyer.address)).toBe(0n);
  expect(await balanceOf(market.market)).toBe(COLLATERAL + PRICE);
  expect(await read(local.market, "purchaseOf", [1n, buyer.address])).toBe(1);
  const mined = db.prepare("SELECT hash, state FROM transactions ORDER BY nonce").all();
  expect(mined.map((row) => row.state)).toEqual(["succeeded", "succeeded"]);
  expect(payment("purchase").tx_hash).toBe(mined[1]?.hash);
});

it("finds the result in the contract when the database is older than the payment", async () => {
  await queueEntry("sale");
  await relayUntilEnded("sale");
  const { tx_hash: txHash } = payment("sale");
  db.exec("UPDATE payments SET state = 'queued', entry_id = NULL, tx_hash = NULL");
  db.exec("DELETE FROM transactions");
  steps = startWorker();

  await steps("relayer");
  expect(payment("sale").state).toBe("queued");
  await steps("events");
  await steps("relayer");
  expect(payment("sale")).toMatchObject({ state: "done", entry_id: "1", tx_hash: txHash });
  expect(await read(local.market, "entryCount", [])).toBe(1n);
});

it("refuses a payment after two rejections, and the next one goes on", async () => {
  await queueEntry("first");
  await relayUntilEnded("first");
  const late = [await participant(PRICE), await participant(PRICE)];
  // One copy is for sale.
  for (const [index, buyer] of late.entries()) {
    queue(`buyer ${index}`, await sign(buyer, PRICE), { entryId: "1" });
  }
  await relayUntilEnded("buyer 0");
  await relayUntilEnded("buyer 1");

  const ends = [payment("buyer 0"), payment("buyer 1")];
  expect(ends.map((end) => end.state)).toContain("done");
  expect(ends).toContainEqual(
    expect.objectContaining({ state: "failed", reason: "rejected: SoldOut" }),
  );
  expect(await balanceOf(market.market)).toBe(COLLATERAL + PRICE);
});

it("does not try again when a commit is signed with a free nonce", async () => {
  await queueEntry("sale");
  db.prepare("UPDATE payments SET nonce = ?").run(generatePrivateKey());
  await steps("relayer");
  expect(payment("sale")).toMatchObject({
    state: "failed",
    reason: "rejected: NonceNotForThisCommit",
  });
});

it("finds a payment that somebody else has submitted, and its return", async () => {
  await queueEntry("sale");
  await relayUntilEnded("sale");
  const buyer = await participant(PRICE);
  const signed = await sign(buyer, PRICE);
  queue("purchase", signed, { entryId: "1" });
  const { from, validAfter, validBefore, nonce, signature } = signed;
  await send(local.usdc, "transferWithAuthorization", [
    from,
    market.market,
    PRICE,
    validAfter,
    validBefore,
    nonce,
    signature,
  ]);

  await relayUntilEnded("purchase");
  expect(payment("purchase").reason).toContain("rejected: ");
  await steps("payments");
  expect(payment("purchase")).toMatchObject({ state: "failed", reason: "intercepted" });
  expect(log).toContain("payment_intercepted");

  await send(local.market, "returnIntercepted", [
    PRICE,
    { from, validAfter, validBefore, nonce, signature },
  ]);
  await steps("events");
  await steps("payments");
  expect(payment("purchase")).toMatchObject({ state: "failed", reason: "returned" });
  expect(await balanceOf(buyer.address)).toBe(PRICE);
});

it("ends a payment that was not submitted in time and takes no money", async () => {
  const seller = await queueEntry("sale");
  // The worker's clock and the chain must agree, so the payment gets a short time instead.
  const now = (await local.client.getBlock()).timestamp;
  db.prepare("UPDATE payments SET valid_before = ?").run(Number(now) + 3);
  await steps("payments");
  expect(payment("sale").state).toBe("queued");
  await passTo(now + 3n);
  await steps("payments");
  expect(payment("sale")).toMatchObject({ state: "failed", reason: "expired" });
  expect(await balanceOf(seller.address)).toBe(COLLATERAL);
});

it("writes no signature, salt or forecast to the log", async () => {
  await queueEntry("sale");
  const rows = db.prepare("SELECT signature FROM payments").all();
  // A second entry of the same seller is rejected, and rejections are logged.
  await relayUntilEnded("sale");
  const buyer = await participant(0n);
  const signed = await sign(buyer, PRICE);
  queue("poor", signed, { entryId: "1" });
  await relayUntilEnded("poor");

  expect(payment("poor").state).toBe("failed");
  for (const secret of [String(rows[0]?.signature), signed.signature, SALT]) {
    expect(log).not.toContain(secret.slice(2));
  }
});
