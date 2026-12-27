import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createSqliteTransactionStore,
  type TransactionHooks,
} from "../adapters/sqlite-transaction-store";
import type { Fees } from "../domain/fees";
import type { Action, Hex } from "../domain/transaction";
import type { Receipt, Simulation, WalletChain } from "../ports/chain";
import { createSender } from "./create-sender";

const LIMIT = 1_000n;
const wallet: Hex = "0xaa";
let db: SqliteDatabase;
let time: number;
let node: ReturnType<typeof createNode>;
let actions: Action[];
let leaseHeld: boolean;
/** Open problems by code and subject. */
let reported: Set<string>;
/** Every time a problem appeared or went away, as in the log. */
let changes: string[];
let reverts: { actionKey: string; nonce: number }[];

beforeEach(() => {
  db = openDatabase();
  time = 1_000_000;
  node = createNode();
  actions = [action("a")];
  leaseHeld = true;
  reported = new Set();
  changes = [];
  reverts = [];
});
afterEach(() => db.close());

const action = (key: string, rest: Partial<Action> = {}): Action => ({
  key,
  call: { to: "0xbb", data: `0x${key}`, value: 0n },
  doneErrors: ["RoundNotOpen"],
  urgent: false,
  ...rest,
});

/** A node that keeps everything in memory. By default it mines each transaction at once. */
function createNode() {
  const state = {
    blockNumber: 100n,
    /** How old the latest block is. */
    blockAgeMs: 0,
    baseFee: 100n,
    balance: 10n ** 18n,
    used: 0,
    foreignPending: 0,
    /** Answers questions about pending transactions from an older state. */
    pendingBehind: 0,
    mines: true,
    simulation: (): Simulation => ({ gas: 100n }),
    broadcasts: [] as Hex[],
    receipts: new Map<Hex, Receipt>(),
    mine(bytes: Hex, succeeded = true) {
      state.blockNumber++;
      state.used++;
      state.receipts.set(hashOf(bytes), { succeeded, blockNumber: state.blockNumber, logs: [] });
    },
  };
  const hashOf = (bytes: Hex): Hex => `${bytes}ff`;
  // The "signed bytes" are the nonce and the fee, enough to tell attempts apart.
  const sign = (nonce: number, fees: Fees) => {
    const signedBytes: Hex = `0x${nonce}_${fees.maxFeePerGas}_${fees.maxPriorityFeePerGas}`;
    return { signedBytes, hash: hashOf(signedBytes) };
  };
  const chain: WalletChain = {
    address: wallet,
    latestBlock: async () => ({
      number: state.blockNumber,
      timestampMs: time - state.blockAgeMs,
      baseFee: state.baseFee,
    }),
    priorityFee: async () => 10n,
    transactionCount: async (at) =>
      state.used + (at === "pending" ? state.foreignPending - state.pendingBehind : 0),
    balance: async () => state.balance,
    simulate: async () => state.simulation(),
    sign: async ({ nonce, fees }) => sign(nonce, fees),
    signAgain: async (bytes, chooseFees) => {
      const [nonce, fee, tip] = bytes.slice(2).split("_");
      const fees = chooseFees({
        maxFeePerGas: BigInt(fee ?? 0),
        maxPriorityFeePerGas: BigInt(tip ?? 0),
      });
      return fees && sign(Number(nonce), fees);
    },
    dataFee: async () => 5n,
    broadcast: async (bytes) => {
      state.broadcasts.push(bytes);
      if (state.mines && !state.receipts.has(hashOf(bytes))) state.mine(bytes);
    },
    receipt: async (hash) => state.receipts.get(hash),
  };
  return Object.assign(state, { chain, hashOf });
}

function createStep(hooks: TransactionHooks = {}, timing: { stepMs?: number } = {}) {
  return createSender({
    chain: node.chain,
    store: createSqliteTransactionStore({
      db,
      chainId: 1,
      wallet,
      holdsLease: () => leaseHeld,
      hooks,
    }),
    problems: {
      report: (code, subject) => {
        const id = `${code} ${subject}`;
        if (!reported.has(id)) changes.push(`+${id}`);
        reported.add(id);
      },
      clear: (code, subject) => {
        const id = `${code} ${subject}`;
        if (reported.delete(id)) changes.push(`-${id}`);
      },
    },
    timing,
    chooseAction: async ({ isDelayed }) => actions.find(({ key }) => !isDelayed(key)),
    maxFeePerGas: LIMIT,
    now: () => time,
    sleep: async (ms) => void (time += ms),
    onEvent: () => {},
    onReverted: (transaction) => void reverts.push(transaction),
  });
}

const problems = () => [...reported].map((id) => id.split(" ")[0]);

const rows = () =>
  db
    .prepare("SELECT action_key, nonce, state FROM transactions ORDER BY rowid")
    .all()
    .map((row) => [row.action_key, row.nonce, row.state].join(" "));

/** Steps for `ms` of the injected clock. */
async function run(step: () => Promise<unknown>, ms: number) {
  const end = time + ms;
  while (time < end) {
    await step();
    time += 1_000;
  }
}

it("sends one transaction per step, each with the next nonce", async () => {
  const step = createStep();
  await step();
  await step();

  expect(rows()).toEqual(["a 0 succeeded", "a 1 succeeded"]);
});

it("asks for the next step at once only after a transaction has succeeded", async () => {
  const step = createStep();
  expect(await step()).toBe("again");
  node.mines = false;
  expect(await step()).toBeUndefined();
});

it("saves the bytes before it broadcasts them", async () => {
  const broadcast = vi.spyOn(node.chain, "broadcast").mockImplementation(async () => {
    expect(rows()).toEqual(["a 0 open"]);
  });
  await createStep()();

  expect(broadcast).toHaveBeenCalledOnce();
});

it("starts nothing new while a transaction is open, and repeats the same bytes", async () => {
  node.mines = false;
  await run(createStep(), 50_000);

  expect(rows()).toEqual(["a 0 open"]);
  expect(node.broadcasts).toHaveLength(2);
  expect(new Set(node.broadcasts).size).toBe(1);
});

it("raises the fee five times, reports the transaction, and closes it when any attempt is mined", async () => {
  node.mines = false;
  const step = createStep();
  await run(step, 280_000);
  expect(problems()).toEqual([]);
  await run(step, 300_000);

  const attempts = [...new Set(node.broadcasts)];
  expect(attempts).toHaveLength(6);
  expect(problems()).toContain("transaction_stuck");

  node.mine(attempts[2] ?? "0x");
  actions = [];
  await step();
  expect(rows()).toEqual([
    "a 0 replaced",
    "a 0 replaced",
    "a 0 succeeded",
    "a 0 replaced",
    "a 0 replaced",
    "a 0 replaced",
  ]);
  expect(problems()).toEqual([]);
});

it("never raises the fee above the limit", async () => {
  node.mines = false;
  node.baseFee = 400n;
  await run(createStep(), 600_000);

  // 810, then 973; the next one would be 1168.
  expect([...new Set(node.broadcasts)]).toEqual(["0x0_810_10", "0x0_973_13"]);
  expect(problems()).toContain("transaction_stuck");
});

it("broadcasts the saved bytes at once after a restart, and may raise the fee again", async () => {
  node.mines = false;
  await run(createStep(), 600_000);
  const before = node.broadcasts.length;
  const step = createStep();
  await step();

  expect(node.broadcasts).toHaveLength(before + 1);
  expect(node.broadcasts.at(-1)).toBe(node.broadcasts.at(-2));

  await run(step, 70_000);
  expect(new Set(node.broadcasts).size).toBe(7);
});

it("goes on when the node takes the transaction but its answer is lost", async () => {
  const { broadcast } = node.chain;
  vi.spyOn(node.chain, "broadcast").mockImplementation(async (bytes) => {
    await broadcast(bytes);
    throw new Error("timeout");
  });
  await createStep()();

  expect(rows()).toEqual(["a 0 succeeded"]);
});

it("does not send after another worker has taken the lease", async () => {
  leaseHeld = false;
  await createStep()();
  expect(rows()).toEqual([]);

  leaseHeld = true;
  node.mines = false;
  const step = createStep();
  await step();
  leaseHeld = false;
  await run(step, 100_000);
  expect(rows()).toEqual(["a 0 open"]);
  expect(new Set(node.broadcasts).size).toBe(1);
});

it("closes the row when somebody else's transaction took the nonce", async () => {
  node.mines = false;
  const step = createStep();
  await step();
  node.used++;
  actions = [];
  await run(step, 50_000);
  expect(rows()).toEqual(["a 0 open"]);

  await run(step, 30_000);
  expect(rows()).toEqual(["a 0 superseded"]);
});

it("waits while somebody else's transaction is pending, and reports it after a minute", async () => {
  node.foreignPending = 1;
  const step = createStep();
  await run(step, 50_000);
  expect(problems()).toEqual([]);
  await run(step, 20_000);
  expect(problems()).toContain("foreign_transaction");
  expect(rows()).toEqual([]);

  node.foreignPending = 0;
  await step();
  expect(rows()).toEqual(["a 0 succeeded"]);
  expect(problems()).toEqual([]);
});

it("waits for a node that has not seen its last transaction or is stuck", async () => {
  const step = createStep();
  await step();
  node.blockNumber -= 1n;
  await run(step, 50_000);
  expect(problems()).toEqual([]);
  await run(step, 20_000);
  expect(problems()).toEqual(["rpc_behind"]);
  node.blockNumber += 1n;
  node.used = 0;
  await step();
  expect(rows()).toHaveLength(1);

  node.used = 1;
  node.blockAgeMs = 61_000;
  await step();
  expect(rows()).toHaveLength(1);
  expect(problems()).toContain("rpc_behind");
});

it("chooses nothing while the node counts fewer pending than mined transactions", async () => {
  const step = createStep();
  await step();
  node.pendingBehind = 1;
  await run(step, 59_000);
  expect(rows()).toEqual(["a 0 succeeded"]);
  expect(problems()).toEqual([]);

  await run(step, 2_000);
  expect(rows()).toEqual(["a 0 succeeded"]);
  expect(problems()).toEqual(["rpc_behind"]);

  node.pendingBehind = 0;
  await step();
  expect(rows()).toEqual(["a 0 succeeded", "a 1 succeeded"]);
  expect(problems()).toEqual([]);
});

it("sends a mined transaction again when a reorganization drops it", async () => {
  const step = createStep();
  await step();
  node.used = 0;
  node.receipts.clear();
  await run(step, 50_000);
  expect(rows()).toEqual(["a 0 succeeded"]);
  expect(node.broadcasts).toHaveLength(1);

  node.mines = false;
  await run(step, 15_000);
  expect(rows()).toEqual(["a 0 open"]);
  expect(problems()).toEqual(["transaction_dropped"]);
  expect(node.broadcasts).toHaveLength(2);
  expect(node.broadcasts[1]).toBe(node.broadcasts[0]);

  node.mine(node.broadcasts[1] ?? "0x");
  actions = [];
  await step();
  expect(rows()).toEqual(["a 0 succeeded"]);
  expect(problems()).toEqual([]);
});

it("leaves a dropped nonce to a person when it was superseded", async () => {
  node.mines = false;
  const step = createStep();
  await step();
  node.used = 1;
  actions = [];
  await run(step, 80_000);
  expect(rows()).toEqual(["a 0 superseded"]);

  node.used = 0;
  actions = [action("b")];
  const before = node.broadcasts.length;
  await run(step, 80_000);
  expect(rows()).toEqual(["a 0 superseded"]);
  expect(node.broadcasts).toHaveLength(before);
  expect(problems()).toContain("nonce_gap");

  // A person has sent an empty transaction with this nonce.
  node.used = 1;
  node.mines = true;
  await step();
  expect(rows()).toEqual(["a 0 superseded", "b 1 succeeded"]);
  expect(problems()).toEqual([]);
});

it("sends dropped transactions again one after another, and nothing without the lease", async () => {
  const step = createStep();
  await step();
  actions = [action("b")];
  await step();
  actions = [];
  node.used = 0;
  node.receipts.clear();
  leaseHeld = false;
  await run(step, 80_000);
  expect(rows()).toEqual(["a 0 succeeded", "b 1 succeeded"]);
  expect(node.broadcasts).toHaveLength(2);

  leaseHeld = true;
  await run(step, 80_000);
  expect(rows()).toEqual(["a 0 succeeded", "b 1 succeeded"]);
  expect(node.used).toBe(2);
  expect(node.broadcasts.slice(2)).toEqual(node.broadcasts.slice(0, 2));
});

it("does not send an open transaction again when its action was done with another nonce", async () => {
  node.mines = false;
  const step = createStep();
  await step();
  const first = node.broadcasts[0] ?? "0x";
  node.used = 1;
  await run(step, 62_000);
  await step();
  expect(rows()).toEqual(["a 0 superseded", "a 1 open"]);

  // The chain dropped the foreign transaction and mined ours, which was public all the time.
  node.used = 0;
  node.mine(first);
  const before = node.broadcasts.length;
  await run(step, 200_000);
  expect(node.broadcasts).toHaveLength(before);
  const gapChanges = () => changes.filter((change) => change.includes("nonce_gap"));
  expect(gapChanges()).toEqual(["+nonce_gap 0xaa nonce 1"]);

  // A person has sent an empty transaction with this nonce.
  node.used = 2;
  actions = [];
  await run(step, 5_000);
  expect(gapChanges()).toEqual(["+nonce_gap 0xaa nonce 1", "-nonce_gap 0xaa nonce 1"]);
});

it("starts a one-minute wait again when the count was right in between", async () => {
  const step = createStep();
  await step();
  actions = [];
  node.used = 0;
  await run(step, 40_000);
  node.used = 1;
  await run(step, 2_000);
  node.used = 0;
  await run(step, 40_000);
  expect(rows()).toEqual(["a 0 succeeded"]);
});

it("lets other actions go on when the wallet cannot pay for one", async () => {
  actions = [action("a"), action("b")];
  vi.spyOn(node.chain, "simulate").mockImplementation(async (call) =>
    call.data === "0xa" ? { unfunded: true } : { gas: 100n },
  );
  const step = createStep();
  await step();
  expect(problems()).toEqual(["gas_empty"]);
  await step();
  expect(rows()).toEqual(["b 0 succeeded"]);
});

it("sends cheaper actions while the wallet cannot pay for a larger one, and reports it once", async () => {
  actions = [action("a"), action("b")];
  vi.spyOn(node.chain, "simulate").mockImplementation(async (call) => ({
    gas: call.data === "0xa" ? 100_000n : 25_000n,
  }));
  node.balance = 10_000_000n;
  const step = createStep();
  await run(step, 30_000);
  expect(rows()).toContain("b 0 succeeded");
  expect(rows().some((row) => row.startsWith("a "))).toBe(false);
  expect(changes.filter((change) => change.includes("gas_empty"))).toEqual(["+gas_empty 0xaa"]);

  node.balance = 10n ** 18n;
  await run(step, 1_000);
  expect(problems()).not.toContain("gas_empty");
});

it("keeps the slow retries of an action that is not urgent when it reverts in a later step", async () => {
  node.mines = false;
  const step = createStep();
  for (let nonce = 0; nonce < 3; nonce++) {
    await run(step, 11_000);
    node.mine(node.broadcasts.at(-1) ?? "0x", false);
    const sent = node.broadcasts.length;
    await run(step, 5_000 * 2 ** nonce - 2_000);
    expect(node.broadcasts).toHaveLength(sent);
    await run(step, 4_000);
  }
  expect(problems()).toEqual(["action_failing"]);
});

it("does not repeat a dropped transaction whose action was sent again later", async () => {
  vi.spyOn(node.chain, "broadcast").mockImplementationOnce(async (bytes) =>
    node.mine(bytes, false),
  );
  const step = createStep();
  await run(step, 6_000);
  expect(rows()).toEqual(["a 0 reverted", "a 1 succeeded"]);

  node.used = 0;
  node.receipts.clear();
  await run(step, 80_000);
  expect(rows()).toEqual(["a 0 reverted", "a 1 succeeded"]);
  expect(problems()).toEqual(["nonce_gap"]);
});

it("first repeats the dropped transaction when a later one is already open", async () => {
  const hooks = { onReopened: vi.fn() };
  const step = createStep(hooks);
  await step();
  node.mines = false;
  actions = [action("b")];
  await step();
  expect(rows()).toEqual(["a 0 succeeded", "b 1 open"]);

  node.used = 0;
  node.receipts.clear();
  await run(step, 80_000);
  expect(rows()).toEqual(["a 0 open", "b 1 open"]);
  expect(hooks.onReopened).toHaveBeenCalledExactlyOnceWith({
    nonce: 0,
    actionKey: "a",
    previousOutcome: "succeeded",
  });
  expect(node.broadcasts.at(-1)).toMatch(/^0x0_/);

  // Raising the fee of the first one is allowed although the second one is open.
  await run(step, 70_000);
  expect(rows()).toEqual(["a 0 open", "b 1 open", "a 0 open"]);

  node.mines = true;
  actions = [];
  await run(step, 60_000);
  expect(rows()).toEqual(["a 0 replaced", "b 1 succeeded", "a 0 succeeded"]);
  expect(problems()).toEqual([]);
});

it("reads nothing older than the block that showed the nonce as used", async () => {
  node.mines = false;
  const step = createStep();
  await step();
  node.used = 1;
  node.blockNumber = 200n;
  await run(step, 80_000);
  expect(rows()[0]).toBe("a 0 superseded");

  const sent = rows().length;
  node.mines = true;
  node.blockNumber = 199n;
  await step();
  expect(rows()).toHaveLength(sent);
});

it("sends nothing after its time is over, even when the node answers later", async () => {
  const { simulate } = node.chain;
  const answer = Promise.withResolvers<void>();
  vi.spyOn(node.chain, "simulate").mockImplementation(async (call, at) => {
    await answer.promise;
    return simulate(call, at);
  });
  await expect(createStep({}, { stepMs: 10 })()).rejects.toThrow("the step took too long");

  answer.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(rows()).toEqual([]);
  expect(node.broadcasts).toEqual([]);
});

it("does not close a transaction after it has lost the lease", async () => {
  vi.spyOn(node.chain, "broadcast").mockImplementation(async (bytes) => {
    node.mine(bytes);
    leaseHeld = false;
  });
  await createStep()();

  expect(rows()).toEqual(["a 0 open"]);
});

it("sends nothing while gas is too expensive or the wallet is empty", async () => {
  const step = createStep();
  node.baseFee = LIMIT;
  await step();
  expect(problems()).toEqual(["gas_price_high"]);

  node.baseFee = 100n;
  // 125 gas at 210, and 5 for the data.
  node.balance = 125n * 210n + 4n;
  await step();
  expect(problems()).toEqual(["gas_empty"]);
  expect(rows()).toEqual([]);

  node.balance++;
  await run(step, 6_000);
  expect(rows()[0]).toBe("a 0 succeeded");
  expect(problems()).toEqual([]);
});

it("does not count work that is already done as a failure", async () => {
  node.simulation = () => ({ rejectedWith: "RoundNotOpen" });
  await run(createStep(), 60_000);

  expect(rows()).toEqual([]);
  expect(problems()).toEqual([]);
});

it("takes the next action while a rejected one waits, and reports the third failure", async () => {
  actions = [action("a"), action("b")];
  vi.spyOn(node.chain, "simulate").mockImplementation(async (call) =>
    call.data === "0xa" ? { rejectedWith: "BadSchedule" } : { gas: 100n },
  );
  const step = createStep();
  await step();
  await step();
  expect(rows()).toEqual(["b 0 succeeded"]);

  await run(step, 20_000);
  expect(problems()).toEqual(["action_failing"]);
});

it("closes a reverted transaction and tries the action again later", async () => {
  node.mines = false;
  vi.spyOn(node.chain, "broadcast").mockImplementationOnce(async (bytes) =>
    node.mine(bytes, false),
  );
  const step = createStep();
  expect(await step()).toBeUndefined();
  expect(await step()).toBeUndefined();
  expect(rows()).toEqual(["a 0 reverted"]);

  node.mines = true;
  await run(step, 6_000);
  expect(rows()).toEqual(["a 0 reverted", "a 1 succeeded"]);
});

it("changes other tables together with the transaction, or not at all", async () => {
  const seen: string[] = [];
  await createStep({
    onFirstAttempt: ({ actionKey }) => void seen.push(`stored ${actionKey}`),
    onClosed: ({ actionKey, outcome }) => void seen.push(`${outcome} ${actionKey}`),
  })();
  expect(seen).toEqual(["stored a", "succeeded a"]);

  const failing = createStep({
    onFirstAttempt: () => {
      throw new Error("no such payment");
    },
  });
  await expect(failing()).rejects.toThrow("no such payment");
  expect(rows()).toHaveLength(1);
  expect(node.broadcasts).toHaveLength(1);
});

it("says that a transaction was mined and failed, also when an earlier process has sent it", async () => {
  node.mines = false;
  // The fee is raised in between: these attempts are one transaction.
  await run(createStep(), 90_000);
  expect(reverts).toEqual([]);
  node.mine(node.broadcasts.at(-1) ?? "0x", false);
  const restarted = createStep();
  await restarted();
  expect(rows().at(-1)).toBe("a 0 reverted");
  expect(reverts).toEqual([{ actionKey: "a", nonce: 0 }]);
  await restarted();
  expect(reverts).toHaveLength(1);
});

it("tells an action that a contract refused it, but not that the node could not run it", async () => {
  const rejections: unknown[] = [];
  actions = [action("a", { onRejected: (rejection) => void rejections.push(rejection) })];
  node.simulation = () => ({ rejectedWith: "the node ran out of memory", byNode: true });
  await createStep()();
  expect(rejections).toEqual([]);

  node.simulation = () => ({ rejectedWith: "SoldOut" });
  await createStep()();
  expect(rejections).toEqual([{ reason: "SoldOut", blockNumber: 100n }]);
});
