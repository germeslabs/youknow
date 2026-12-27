import { hashForecast } from "@youknow/shared";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inTransaction } from "#/platform/sqlite/transaction";
import {
  createSqlitePaymentChanges,
  createSqlitePaymentStore,
} from "../adapters/sqlite-payment-store";
import type { Entry, Hex, Payment } from "../domain/payment";
import type { MarketChain } from "../ports/market-chain";
import { createAccountedResolver } from "./create-accounted-resolver";
import { createPaymentChecker } from "./create-payment-checker";
import { createPaymentSender } from "./create-payment-sender";

const MARKET: Hex = `0x${"a".repeat(40)}`;
const SELLER: Hex = `0x${"5".repeat(40)}`;
const SALT: Hex = `0x${"7".repeat(64)}`;
const HASH: Hex = `0x${"e".repeat(64)}`;
const START = 10_000;
const PROBS = [6200, 4000];
const commitHash = hashForecast({ roundId: 1n, seller: SELLER, probs: PROBS, salt: SALT });
const ENTRY: Entry = { roundId: 1n, seller: MARKET, price: 10n, commitHash: HASH };
const ETHER = 10n ** 18n;

let db: SqliteDatabase;
let node: ReturnType<typeof createNode>;
let leaseHeld: boolean;
let problems: Set<string>;
let worker: ReturnType<typeof startWorker>;

beforeEach(() => {
  db = openDatabase();
  node = createNode();
  leaseHeld = true;
  problems = new Set();
  worker = startWorker();
});
afterEach(() => db.close());

/** `time` is the time of the latest block and of the server, in seconds. */
function createNode() {
  const state = {
    block: 100n,
    time: START - 300,
    blockAge: 0,
    balance: ETHER,
    isGasTooExpensive: false,
    round: { start: BigInt(START), assetCount: 2 } as
      | { start: bigint; assetCount: number }
      | undefined,
    knows: true,
    entry: ENTRY as Entry | undefined,
    accounted: new Set<string>(),
    used: new Set<string>(),
    requests: 0,
    failsFor: undefined as string | undefined,
  };
  const ask = async <Result>(payment: Payment, answer: Result) => {
    state.requests++;
    if (payment.id === state.failsFor) throw new Error("the node is down");
    return answer;
  };
  const chain: MarketChain = {
    knows: () => state.knows,
    until: () => chain,
    latestBlock: async () => ({ number: state.block, timestampMs: state.time * 1000 }),
    relayerBalance: async () => state.balance,
    round: (payment) => ask(payment, state.round),
    entry: (_entryId, payment) => ask(payment, state.entry),
    isAccounted: (payment) => ask(payment, state.accounted.has(payment.id)),
    isUsed: (payment) => ask(payment, state.used.has(payment.id)),
    encode: () => ({ to: MARKET, data: "0x01", value: 0n }),
    entryIn: (logs) => (logs.length > 0 ? 7n : undefined),
  };
  return { chain, state };
}

function startWorker(deadlineMs?: number) {
  const store = createSqlitePaymentStore({ db, holdsLease: () => leaseHeld });
  const reporter = {
    report: (code: string, subject: string) => void problems.add(`${code} ${subject}`),
    clear: (code: string, subject: string) => void problems.delete(`${code} ${subject}`),
  };
  const resolver = createAccountedResolver({ store, problems: reporter });
  const now = () => (node.state.time + node.state.blockAge) * 1000;
  const shared = { store, chain: node.chain, problems: reporter, resolver, now };
  const { chooseAction, hooks } = createPaymentSender({
    ...shared,
    changes: createSqlitePaymentChanges(db),
    isGasTooExpensive: async () => node.state.isGasTooExpensive,
  });
  const choose = (delayed: string[] = []) =>
    chooseAction({
      block: { number: node.state.block, timestampMs: node.state.time * 1000, baseFee: 1n },
      isDelayed: (key) => delayed.includes(key),
    });
  /** As the queue does it, inside its own database transaction. */
  const inQueue = (work: (own: typeof hooks) => void) => inTransaction(db, () => work(hooks));
  return {
    choose,
    inQueue,
    check: createPaymentChecker({ ...shared, ...(deadlineMs ? { deadlineMs } : {}) }),
  };
}

function addPayment(id: string, columns: Record<string, string | number | null> = {}) {
  const row = {
    id,
    chain_id: 84532,
    market: MARKET,
    kind: "commit",
    round_id: "1",
    entry_id: null,
    commit_hash: commitHash,
    price: "10",
    collateral: "16",
    from_address: SELLER,
    valid_after: 0,
    valid_before: START - 5,
    nonce: `0x${id}`,
    signature: "0x5ec2e7",
    state: "queued",
    created_at: 1,
    ...columns,
  };
  const names = Object.keys(row);
  db.prepare(
    `INSERT INTO payments (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
  ).run(...Object.values(row));
}
const buy = { kind: "buy", entry_id: "3", commit_hash: HASH, seller: MARKET, collateral: null };

function addForecast(columns: { probs?: number[]; seller?: Hex; hash?: Hex } = {}) {
  const { probs = PROBS, seller = SELLER, hash = commitHash } = columns;
  db.prepare("INSERT INTO envelopes VALUES (84532, ?, ?, '1', ?, ?, ?, 1)").run(
    MARKET,
    hash,
    seller,
    JSON.stringify(probs),
    SALT,
  );
}

function addEvent(name: string, columns: { entryId?: string; data?: Record<string, string> }) {
  const index = db.prepare("SELECT COUNT(*) AS count FROM events").get()?.count as number;
  db.prepare("INSERT INTO events VALUES (84532, ?, 99, 1, ?, ?, ?, '1', ?, ?, ?)").run(
    MARKET,
    HASH,
    index,
    name,
    columns.entryId ?? null,
    SELLER,
    JSON.stringify(columns.data ?? {}),
  );
}
const readEventsUpTo = (block: number) =>
  db.prepare("INSERT OR REPLACE INTO cursors VALUES (84532, ?, ?, 1)").run(MARKET, block);

function addTransaction(id: string, nonce: number, state: string, hash: string) {
  db.prepare("INSERT INTO transactions VALUES (84532, ?, '0xaa', ?, ?, '0x', ?, 1, 1, 1)").run(
    hash,
    nonce,
    `pay:${id}`,
    state,
  );
}

const payment = (id: string) => ({
  ...db.prepare("SELECT state, reason, entry_id, tx_hash FROM payments WHERE id = ?").get(id),
});

describe("choosing a payment", () => {
  it("takes the one that expires first and skips delayed ones", async () => {
    addPayment("late", { ...buy, valid_before: START - 5 });
    addPayment("soon", { ...buy, valid_before: START - 50 });

    expect((await worker.choose())?.key).toBe("pay:soon");
    expect((await worker.choose(["pay:soon"]))?.key).toBe("pay:late");
  });

  it("sends a new entry with a matching forecast", async () => {
    addPayment("a");
    addForecast();
    expect((await worker.choose())?.key).toBe("pay:a");
  });

  it.each<[string, () => void]>([
    ["no_forecast", () => {}],
    // The contract accepts a copied hash, so somebody else's forecast must not count.
    ["no_forecast", () => addForecast({ seller: `0x${"6".repeat(40)}` })],
    ["forecast_mismatch", () => addForecast({ probs: [6200, 4001] })],
    [
      "wrong_forecast_length",
      () => {
        node.state.round = { start: BigInt(START), assetCount: 3 };
        addForecast();
      },
    ],
    [
      "valid_too_long",
      () => {
        node.state.round = { start: BigInt(START - 6), assetCount: 2 };
        addForecast();
      },
    ],
  ])("fails with %s and sends nothing", async (reason, prepare) => {
    addPayment("a");
    prepare();
    expect(await worker.choose()).toBeUndefined();
    expect(payment("a")).toMatchObject({ state: "failed", reason });
  });

  it.each<[string, Partial<Entry>]>([
    ["round", { roundId: 2n }],
    ["price", { price: 15n }],
    ["forecast", { commitHash }],
    ["seller", { seller: SELLER }],
  ])("does not buy an entry with another %s than agreed", async (_what, change) => {
    addPayment("a", buy);
    expect(await worker.choose()).toBeDefined();
    node.state.entry = { ...ENTRY, ...change };
    expect(await worker.choose()).toBeUndefined();
    expect(payment("a")).toMatchObject({ state: "failed", reason: "entry_changed" });
  });

  it("waits when the node does not know the round yet", async () => {
    addPayment("a");
    node.state.round = undefined;
    expect(await worker.choose()).toBeUndefined();
    expect(payment("a").state).toBe("queued");
  });

  it("keeps the last ETH of the relayer for other work", async () => {
    addPayment("a", buy);
    node.state.balance = ETHER / 2_000n - 1n;
    expect(await worker.choose()).toBeUndefined();
    expect(problems).toContain("payments_paused relayer");

    node.state.balance = ETHER;
    expect(await worker.choose()).toBeDefined();
    expect(problems.size).toBe(0);
  });

  it("tells the site that it is ready, also without payments, but not when ETH is low", async () => {
    const readyAt = () =>
      db.prepare("SELECT updated_at FROM worker_status WHERE name = 'payments_ready'").get()
        ?.updated_at;
    await worker.choose();
    const first = node.state.time * 1000;
    expect(readyAt()).toBe(first);

    node.state.time += 20;
    node.state.balance = 0n;
    await worker.choose();
    expect(readyAt()).toBe(first);
    expect(problems).toContain("payments_paused relayer");

    node.state.balance = ETHER;
    await worker.choose();
    expect(readyAt()).toBe(first + 20_000);
  });

  it("takes no payments while the gas price is above the limit", async () => {
    const isReady = () =>
      db.prepare("SELECT 1 FROM worker_status WHERE name = 'payments_ready'").get() !== undefined;
    addPayment("a", buy);
    node.state.isGasTooExpensive = true;
    expect(await worker.choose()).toBeUndefined();
    expect(isReady()).toBe(false);
    expect(problems).toContain("payments_paused relayer");

    node.state.isGasTooExpensive = false;
    expect(await worker.choose()).toBeDefined();
    expect(isReady()).toBe(true);
    expect(problems).not.toContain("payments_paused relayer");
  });

  it("does not fail a payment that was sent while an old answer was on its way", async () => {
    addPayment("a", buy);
    const late = Promise.withResolvers<Entry>();
    const answer = node.chain.entry;
    node.chain.entry = () => late.promise;
    const oldStep = worker.choose();
    await vi.waitFor(() => expect(node.state.requests).toBeGreaterThan(0));

    // That step has run out of time, and the next one sends the payment.
    node.chain.entry = answer;
    const action = await worker.choose();
    worker.inQueue((hooks) => hooks.onFirstAttempt({ actionKey: "pay:a" }));
    late.resolve({ ...ENTRY, price: 11n });
    await oldStep;
    expect(payment("a")).toMatchObject({ state: "sent", reason: null });
    // The same for a refused simulation.
    for (const blockNumber of [101n, 102n]) action?.onRejected({ reason: "SoldOut", blockNumber });
    expect(payment("a")).toMatchObject({ state: "sent", reason: null });
  });

  it("reports a contract that it does not know and sends the other payments", async () => {
    addPayment("a", buy);
    node.state.knows = false;
    expect(await worker.choose()).toBeUndefined();
    expect(problems).toContain(`unknown_market ${MARKET}`);
    expect(payment("a").state).toBe("queued");
  });

  it("changes nothing without the lease", async () => {
    addPayment("a");
    leaseHeld = false;
    await worker.choose();
    expect(payment("a").state).toBe("queued");
    expect(
      db.prepare("SELECT 1 FROM worker_status WHERE name = 'payments_ready'").get(),
    ).toBeUndefined();
  });
});

describe("a rejected payment", () => {
  const reject = async (reason: string) => {
    const action = await worker.choose();
    action?.onRejected({ reason, blockNumber: node.state.block });
  };

  it("fails only after a second rejection at a newer and fresh block", async () => {
    addPayment("a", buy);
    addPayment("b", { ...buy, entry_id: "4" });
    await reject("UnknownEntry");
    expect(payment("a").state).toBe("queued");

    // The same block says nothing new, and the other payment goes on.
    expect((await worker.choose())?.key).toBe("pay:b");
    node.state.block++;
    node.state.blockAge = 11;
    expect((await worker.choose())?.key).toBe("pay:b");
    node.state.blockAge = 0;
    readEventsUpTo(Number(node.state.block) + 1);
    expect((await worker.choose())?.key).toBe("pay:b");

    node.state.block++;
    await reject("SoldOut");
    expect(payment("a")).toMatchObject({ state: "failed", reason: "rejected: SoldOut" });
  });

  it.each(["NonceNotForThisCommit", "NonceReservedForCommits"])(
    "fails at once with %s, which no other block can change",
    async (reason) => {
      addPayment("a", buy);
      await reject(reason);
      expect(payment("a")).toMatchObject({ state: "failed", reason: `rejected: ${reason}` });
    },
  );

  it("starts counting again after it was sent", async () => {
    addPayment("a", buy);
    await reject("UnknownEntry");
    worker.inQueue((hooks) => hooks.onFirstAttempt({ actionKey: "pay:a" }));
    worker.inQueue((hooks) => hooks.onClosed({ actionKey: "pay:a", outcome: "superseded" }));
    node.state.block++;
    await reject("UnknownEntry");
    expect(payment("a").state).toBe("queued");
  });
});

describe("in step with the queue", () => {
  const first = { actionKey: "pay:a" };
  const log = { address: MARKET, topics: [], data: "0x" as const };

  it("is done with the entry from the mined transaction", () => {
    addPayment("a");
    worker.inQueue((hooks) => hooks.onFirstAttempt(first));
    expect(payment("a").state).toBe("sent");
    worker.inQueue((hooks) =>
      hooks.onClosed({ ...first, outcome: "succeeded", hash: HASH, logs: [log] }),
    );
    expect(payment("a")).toEqual({ state: "done", reason: null, entry_id: "7", tx_hash: HASH });

    worker.inQueue((hooks) => hooks.onReopened({ ...first, previousOutcome: "succeeded" }));
    expect(payment("a")).toEqual({ state: "sent", reason: null, entry_id: null, tx_hash: null });
  });

  it("does not let the queue store a transaction for a payment that has ended", () => {
    addPayment("a", { state: "failed", reason: "expired" });
    expect(() => worker.inQueue((hooks) => hooks.onFirstAttempt(first))).toThrow("not queued");
  });

  it("ignores the other actions of the relayer", () => {
    worker.inQueue((hooks) => hooks.onFirstAttempt({ actionKey: "reveal:1" }));
    worker.inQueue((hooks) => hooks.onClosed({ actionKey: "reveal:1", outcome: "reverted" }));
  });

  it.each(["reverted", "superseded"] as const)(
    "goes back to the queue after %s, but not when it has expired",
    (outcome) => {
      addPayment("a", { state: "sent" });
      addPayment("b", { state: "failed", reason: "expired" });
      worker.inQueue((hooks) => hooks.onClosed({ ...first, outcome }));
      worker.inQueue((hooks) => hooks.onClosed({ actionKey: "pay:b", outcome }));
      expect(payment("a").state).toBe("queued");
      expect(payment("b")).toMatchObject({ state: "failed", reason: "expired" });
    },
  );

  it("fails after three reverted transactions, also after a restart", async () => {
    addPayment("a", buy);
    addTransaction("a", 1, "reverted", "0x1");
    addTransaction("a", 2, "replaced", "0x2");
    addTransaction("a", 2, "reverted", "0x3");
    addTransaction("a", 3, "superseded", "0x4");
    addTransaction("b", 4, "reverted", "0x5");
    expect(await worker.choose()).toBeDefined();

    addTransaction("a", 5, "reverted", "0x6");
    expect(await startWorker().choose()).toBeUndefined();
    expect(payment("a")).toMatchObject({ state: "failed", reason: "reverted" });
  });
});

describe("a payment that the contract has accounted for", () => {
  it("waits for the events and then takes the result from them", async () => {
    addPayment("a");
    node.state.accounted.add("a");
    readEventsUpTo(99);
    expect(await worker.choose()).toBeUndefined();
    expect(payment("a").state).toBe("queued");

    addEvent("ForecastCommitted", { entryId: "4", data: { commitHash } });
    readEventsUpTo(100);
    // The node goes on, but the event cannot be later than the first block that showed it.
    node.state.block = 150n;
    await worker.choose();
    expect(payment("a")).toEqual({ state: "done", reason: null, entry_id: "4", tx_hash: HASH });
  });

  it("is returned, although the buyer has bought the same entry in another way", async () => {
    addPayment("a", { ...buy, state: "failed", reason: "intercepted" });
    node.state.accounted.add("a");
    addEvent("ForecastBought", { entryId: "3" });
    addEvent("InterceptedReturned", { data: { nonce: "0xa" } });
    readEventsUpTo(100);
    await worker.check();
    expect(payment("a")).toMatchObject({ state: "failed", reason: "returned", tx_hash: null });
  });

  it("is sent again when a reorganization has undone it", async () => {
    addPayment("a", buy);
    node.state.accounted.add("a");
    readEventsUpTo(99);
    await worker.choose();
    readEventsUpTo(101);
    node.state.block = 101n;
    // The events alone never lead to another attempt.
    expect(await worker.choose()).toBeUndefined();
    expect(problems).toContain("payment_unclear a");

    node.state.block = 102n;
    node.state.accounted.clear();
    expect((await worker.choose())?.key).toBe("pay:a");
    expect(problems.size).toBe(0);
  });

  it("expires when a reorganization has undone it and the time is over", async () => {
    addPayment("a", buy);
    node.state.accounted.add("a");
    readEventsUpTo(99);
    await worker.choose();
    readEventsUpTo(101);
    node.state.accounted.clear();
    node.state.time = START;
    await worker.check();
    expect(payment("a")).toMatchObject({ state: "failed", reason: "expired" });
  });

  it("finds an event that a reorganization has moved to a later block", async () => {
    addPayment("a", buy);
    node.state.accounted.add("a");
    readEventsUpTo(100);
    await worker.choose();
    node.state.block = 105n;
    await worker.choose();
    addEvent("ForecastBought", { entryId: "3" });
    readEventsUpTo(105);
    await worker.choose();
    expect(payment("a").state).toBe("done");
    expect(problems.size).toBe(0);
  });

  it("is reported when the events do not explain it", async () => {
    addPayment("a", buy);
    node.state.accounted.add("a");
    readEventsUpTo(100);
    await worker.choose();
    expect(problems).toContain("payment_unclear a");
    expect(payment("a").state).toBe("queued");
  });
});

describe("the checker", () => {
  it.each(["queued", "sent"])("ends a %s payment only after its time", async (state) => {
    addPayment("a", { state });
    node.state.time = START - 6;
    await worker.check();
    expect(payment("a").state).toBe(state);
    node.state.time = START - 5;
    await worker.check();
    expect(payment("a")).toMatchObject({ state: "failed", reason: "expired" });
  });

  it("leaves an accounted payment on its way to the queue", async () => {
    addPayment("a", { state: "sent" });
    node.state.accounted.add("a");
    node.state.time = START;
    await worker.check();
    expect(payment("a").state).toBe("sent");
  });

  it("finds an intercepted payment before it expires, until the money is back", async () => {
    addPayment("a", { ...buy, state: "failed", reason: "rejected: used" });
    node.state.used.add("a");
    await worker.check();
    expect(payment("a").reason).toBe("intercepted");
    expect(problems).toContain("payment_intercepted a");

    node.state.accounted.add("a");
    addEvent("InterceptedReturned", { data: { nonce: "0xa" } });
    readEventsUpTo(100);
    await worker.check();
    await worker.check();
    expect(payment("a").reason).toBe("returned");
    expect(problems.size).toBe(0);
  });

  it("looks only at the newest payment when the same order was signed again", async () => {
    addPayment("a", { nonce: "0x1", state: "failed", reason: "expired" });
    addPayment("b", { nonce: "0x1", state: "done" });
    node.state.accounted.add("a");
    addEvent("ForecastCommitted", { entryId: "4", data: { commitHash } });
    readEventsUpTo(100);
    await worker.check();
    expect(payment("a")).toMatchObject({ state: "failed", reason: "expired" });
  });

  it("completes the live payment when the transaction of an expired one is mined after all", () => {
    addPayment("a", { nonce: "0x1", state: "failed", reason: "expired" });
    addPayment("b", { nonce: "0x1" });
    const log = { address: MARKET, topics: [], data: "0x" as const };
    worker.inQueue((hooks) =>
      hooks.onClosed({ actionKey: "pay:a", outcome: "succeeded", hash: HASH, logs: [log] }),
    );
    expect(payment("a").state).toBe("failed");
    expect(payment("b")).toMatchObject({ state: "done", entry_id: "7", tx_hash: HASH });
  });

  it("queues the live payment again when a reorganization drops the transaction of the expired one", async () => {
    addForecast();
    addPayment("a", { nonce: "0x1", state: "failed", reason: "expired" });
    addPayment("b", { nonce: "0x1" });
    addPayment("c", { nonce: "0x2", state: "done", entry_id: "8", tx_hash: "0x8" });
    const mined = { actionKey: "pay:a", outcome: "succeeded", hash: HASH } as const;
    const log = { address: MARKET, topics: [], data: "0x" as const };
    worker.inQueue((hooks) => hooks.onClosed({ ...mined, logs: [log] }));
    worker.inQueue((hooks) =>
      hooks.onReopened({ actionKey: "pay:a", previousOutcome: "succeeded" }),
    );
    expect(payment("a")).toMatchObject({ state: "failed", reason: "expired" });
    expect(payment("b")).toEqual({ state: "queued", reason: null, entry_id: null, tx_hash: null });
    expect(payment("c")).toMatchObject({ state: "done", entry_id: "8" });

    // Mined again: done. Lost for good: the live payment is sent itself.
    expect((await worker.choose())?.key).toBe("pay:b");
    worker.inQueue((hooks) => hooks.onClosed({ ...mined, logs: [log] }));
    expect(payment("b")).toMatchObject({ state: "done", entry_id: "7", tx_hash: HASH });
  });

  it("closes the problem when a person finds that the authorization was cancelled", async () => {
    addPayment("a", { ...buy, state: "failed", reason: "expired" });
    node.state.used.add("a");
    await worker.check();
    db.exec("UPDATE payments SET reason = 'cancelled' WHERE id = 'a'");
    await worker.check();
    expect(problems.size).toBe(0);
  });

  it("asks about a failed payment until it has expired, and then no more", async () => {
    addPayment("a", { ...buy, state: "failed", reason: "rejected: SoldOut" });
    await worker.check();
    node.state.time = START;
    await worker.check();
    const { requests } = node.state;
    await worker.check();
    expect(node.state.requests).toBe(requests);
    expect(payment("a").reason).toBe("rejected: SoldOut");
  });

  it("gives every payment a turn when a step has no time for all of them", async () => {
    const ids = Array.from({ length: 25 }, (_, index) => `p${String(index).padStart(2, "0")}`);
    for (const [index, id] of ids.entries()) {
      addPayment(id, { ...buy, nonce: `0x${id}`, state: "failed", valid_before: START - index });
    }
    // The first group uses up the time of the step.
    const seen: string[] = [];
    node.chain.isAccounted = async ({ id }) => {
      seen.push(id);
      node.state.time += 1.1;
      return false;
    };
    node.state.time = 0;
    for (let i = 0; i < 3; i++) await worker.check();

    expect(seen.slice(0, 25).toSorted()).toEqual(ids);
    expect(seen.slice(25)).toEqual(ids.slice(0, 5));
  });

  it("fails when no time was left for any payment, and goes on in the next step", async () => {
    addPayment("a", { ...buy, state: "failed", reason: "expired" });
    node.state.used.add("a");
    const { latestBlock } = node.chain;
    node.chain.latestBlock = async () => {
      node.state.blockAge += 11;
      return latestBlock();
    };
    await expect(worker.check()).rejects.toThrow("no time was left");
    expect(payment("a").reason).toBe("expired");

    node.chain.latestBlock = latestBlock;
    await worker.check();
    expect(payment("a").reason).toBe("intercepted");
  });

  // Without an index that covers failed rows this takes far longer than the time limit of a test.
  it("finds the payments to check fast among many failed ones", () => {
    addPayment("a", { ...buy, state: "failed", reason: "expired" });
    db.exec(`
      WITH RECURSIVE numbers (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < 24000)
      INSERT INTO payments SELECT 'p' || n, chain_id, market, kind, round_id, entry_id, commit_hash, seller, price,
        collateral, from_address, valid_after, valid_before, '0x' || n, signature, state, reason, tx_hash, created_at
      FROM payments, numbers`);
    const store = createSqlitePaymentStore({ db, holdsLease: () => true });
    expect(store.toCheck(START)).toHaveLength(24_001);
  });

  it("changes nothing with an answer that comes after the deadline", async () => {
    addPayment("a", { ...buy, state: "failed", reason: "rejected: used" });
    node.state.used.add("a");
    node.chain.until = (signal) => ({
      ...node.chain,
      isUsed: () =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve(true));
        }),
    });
    await expect(startWorker(20).check()).rejects.toThrow("took too long");
    expect(payment("a").reason).toBe("rejected: used");
  });

  it("checks the others when the node fails for one, and does not hide the failure", async () => {
    addPayment("a", { state: "sent", valid_before: 1 });
    addPayment("b", { state: "sent", valid_before: 2 });
    node.state.failsFor = "a";
    await expect(worker.check()).rejects.toThrow("the node is down");
    expect(payment("a").state).toBe("sent");
    expect(payment("b").state).toBe("failed");
  });
});
