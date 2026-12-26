import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { createClient, custom, encodeFunctionData, type Hex, http } from "viem";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSqliteTransactionStore } from "#/features/transactions/adapters/sqlite-transaction-store";
import { createViemWalletChain } from "#/features/transactions/adapters/viem-wallet-chain";
import type { Action } from "#/features/transactions/domain/transaction";
import type { WalletChain } from "#/features/transactions/ports/chain";
import { type ChooseActionFn, createSender } from "#/features/transactions/usecases/create-sender";
import { CHAIN_ID, type LocalChain, organizer, relayer, startLocalChain } from "./local-chain";

const GWEI = 10n ** 9n;
let local: LocalChain;
let db: SqliteDatabase;
let clockOffset: number;
/** What happens to a broadcast: it reaches the node, or it is lost and the worker sees a success. */
let network: "works" | "loses transactions";
let broadcasts: Hex[];
let events: string[];
let problems: Set<string>;

beforeEach(async () => {
  local = await startLocalChain();
  db = openDatabase();
  clockOffset = 0;
  network = "works";
  broadcasts = [];
  events = [];
  problems = new Set();
}, 20_000);
afterEach(async () => {
  db.close();
  await local.stop();
});

const now = () => Date.now() + clockOffset;

/** Moves the worker's clock and the chain forward together. */
async function passTime(ms: number) {
  clockOffset += ms;
  await local.client.setNextBlockTimestamp({ timestamp: BigInt(Math.floor(now() / 1000)) });
  await local.client.mine({ blocks: 1 });
}

function connect(): WalletChain {
  const node = http(local.url, { retryCount: 0 })({});
  const client = createClient({
    cacheTime: 0,
    transport: custom(
      {
        request: async ({ method, params }) => {
          if (method === "eth_sendRawTransaction") {
            broadcasts.push(params[0]);
            if (network === "loses transactions") return `0x${"0".repeat(64)}`;
          }
          return node.request({ method, params });
        },
      },
      { retryCount: 0 },
    ),
  });
  return createViemWalletChain({
    client,
    chainId: CHAIN_ID,
    account: organizer,
    errorAbi: local.market.abi,
  });
}

/** A worker process: a new one knows only what is in the database and on the chain. */
function startWorker(chooseAction: ChooseActionFn, chain = connect()) {
  return createSender({
    chain,
    store: createSqliteTransactionStore({
      db,
      chainId: CHAIN_ID,
      wallet: chain.address,
      holdsLease: () => true,
    }),
    problems: {
      report: (code) => void problems.add(code),
      clear: (code) => void problems.delete(code),
    },
    chooseAction,
    maxFeePerGas: 100n * GWEI,
    now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    onEvent: (message, { reason }) => void events.push(reason ? `${message}: ${reason}` : message),
    timing: { receiptPollMs: 20, receiptWaitMs: 200 },
  });
}

/** Somebody else sends from the same wallet. Anvil answers before the block is there, and the next step must see it. */
async function useNonceElsewhere() {
  const hash = await local.client.sendTransaction({ to: relayer.address, value: 1n });
  await local.client.waitForTransactionReceipt({ hash });
}

const roundCount = (blockNumber?: bigint) =>
  local.client.readContract({
    ...local.market,
    functionName: "roundCount",
    ...(blockNumber === undefined ? {} : { blockNumber }),
  });

function openRound(start: number, key = `open:${local.market.address}:${start}:3300`): Action {
  const eth: Hex = `0x${"11".repeat(32)}`;
  const dollar: Hex = `0x${"00".repeat(32)}`;
  return {
    key,
    call: {
      to: local.market.address,
      value: 0n,
      data: encodeFunctionData({
        abi: local.market.abi,
        functionName: "openRound",
        args: [BigInt(start), 3300n, [eth], dollar, 3600n, 21600n],
      }),
    },
    doneErrors: [],
    urgent: false,
  };
}

/** The rule that the worker will use: open a round only when the contract does not have it. */
const openMissingRound: ChooseActionFn = async ({ block, isDelayed }) => {
  const action = openRound(Math.floor(now() / 1000) + 7200, "open:the-round");
  if (isDelayed(action.key) || (await roundCount(block.number)) !== 0n) return undefined;
  return action;
};

const states = () =>
  db
    .prepare("SELECT state FROM transactions ORDER BY rowid")
    .all()
    .map((row) => row.state);

it("opens a round once, however many steps follow", async () => {
  const step = startWorker(openMissingRound);
  for (let i = 0; i < 4; i++) await step();

  expect(await roundCount()).toBe(1n);
  expect(states()).toEqual(["succeeded"]);
});

const crash = () => Promise.reject(new Error("the process was killed"));
it.each<[string, (chain: WalletChain) => Partial<WalletChain>, boolean]>([
  ["before the bytes are stored", () => ({ sign: crash }), false],
  ["after storing, before the broadcast", () => ({ broadcast: crash, receipt: crash }), false],
  ["after the broadcast, before the receipt", () => ({ receipt: crash }), true],
])("has exactly one round after a restart when it is killed %s", async (_when, broken, isMined) => {
  const chain = connect();
  await expect(startWorker(openMissingRound, { ...chain, ...broken(chain) })()).rejects.toThrow(
    "the process was killed",
  );
  // Anvil answers a broadcast before the block is there.
  await vi.waitFor(async () => expect(await roundCount()).toBe(isMined ? 1n : 0n));

  const restarted = startWorker(openMissingRound);
  for (let i = 0; i < 4; i++) await restarted();

  expect(await roundCount()).toBe(1n);
  expect(states()).toEqual(["succeeded"]);
});

it("replaces a transaction that is not mined with a higher fee, and the node accepts it", async () => {
  const step = startWorker(openMissingRound);
  // The first attempt waits in the node, so the second one is a real replacement.
  await local.client.setAutomine(false);
  await step();
  expect(states()).toEqual(["open"]);

  // A block without the waiting transaction: its fee is below the new base fee.
  await local.client.setNextBlockBaseFeePerGas({ baseFeePerGas: 20n * GWEI });
  await passTime(61_000);
  expect(await roundCount()).toBe(0n);
  await step();
  expect(states()).toEqual(["open", "open"]);
  expect(events.filter((event) => event.includes("did not confirm"))).toEqual([]);

  await local.client.mine({ blocks: 1 });
  await step();
  expect(states()).toEqual(["replaced", "succeeded"]);
  expect(await roundCount()).toBe(1n);
});

it("raises the fee at most five times, and any attempt can still be mined", async () => {
  network = "loses transactions";
  const step = startWorker(openMissingRound);
  await step();
  for (let i = 0; i < 8; i++) {
    await passTime(61_000);
    await step();
  }
  const attempts = [...new Set(broadcasts)];
  expect(attempts).toHaveLength(6);
  expect(problems).toContain("transaction_stuck");

  await local.client.sendRawTransaction({ serializedTransaction: attempts[1] ?? "0x" });
  await step();
  expect(states()).toEqual([
    "replaced",
    "succeeded",
    "replaced",
    "replaced",
    "replaced",
    "replaced",
  ]);
  expect(problems).toEqual(new Set());
  expect(await roundCount()).toBe(1n);
});

it("recovers from a stuck transaction after a restart", async () => {
  network = "loses transactions";
  const step = startWorker(openMissingRound);
  await step();
  for (let i = 0; i < 7; i++) {
    await passTime(61_000);
    await step();
  }
  expect(problems).toContain("transaction_stuck");

  network = "works";
  await startWorker(openMissingRound)();
  expect(states().at(-1)).toBe("succeeded");
  expect(await roundCount()).toBe(1n);
});

it("closes a transaction that reverts on the chain and uses the next nonce", async () => {
  // The start is still ahead when the call is simulated, and has passed when it is mined.
  const start = Math.floor(now() / 1000) + 30;
  let action: Action | undefined = openRound(start);
  network = "loses transactions";
  const step = startWorker(async () => action);
  await step();
  await passTime(40_000);
  network = "works";
  await step();
  expect(states()).toEqual(["reverted"]);
  expect(await roundCount()).toBe(0n);

  action = openRound(Math.floor(now() / 1000) + 7200);
  await step();
  expect(states()).toEqual(["reverted", "succeeded"]);
  expect(await roundCount()).toBe(1n);
});

it("sends a transaction again when a reorganization drops the block with it", async () => {
  const before = await local.client.snapshot();
  const step = startWorker(openMissingRound);
  await step();
  expect(states()).toEqual(["succeeded"]);

  await local.client.revert({ id: before });
  await local.client.mine({ blocks: 5 });
  expect(await roundCount()).toBe(0n);
  await step();
  await passTime(61_000);
  await step();
  expect(states()).toEqual(["open"]);
  expect(problems).toContain("transaction_dropped");

  await step();
  expect(states()).toEqual(["succeeded"]);
  expect(problems).toEqual(new Set());
  expect(new Set(broadcasts).size).toBe(1);
  expect(await roundCount()).toBe(1n);
});

it("first sends the dropped transaction when a reorganization hits while a later one is open", async () => {
  const soon = Math.floor(now() / 1000) + 7200;
  const opened = new Set<string>();
  // Two different rounds. Each is chosen once, as if the contract was asked.
  const step = startWorker(async () => {
    const next = [openRound(soon), openRound(soon + 3600)].find(({ key }) => !opened.has(key));
    if (next) opened.add(next.key);
    return next;
  });
  const before = await local.client.snapshot();
  await step();
  network = "loses transactions";
  await step();
  expect(states()).toEqual(["succeeded", "open"]);

  await local.client.revert({ id: before });
  await local.client.mine({ blocks: 5 });
  await step();
  await passTime(61_000);
  await step();
  expect(states()).toEqual(["open", "open"]);

  network = "works";
  await passTime(31_000);
  for (let i = 0; i < 3; i++) await step();
  expect(states()).toEqual(["succeeded", "succeeded"]);
  expect(await roundCount()).toBe(2n);
  expect(problems).toEqual(new Set());
});

it("goes on after somebody else used the nonce of its transaction", async () => {
  network = "loses transactions";
  const step = startWorker(openMissingRound);
  await step();
  await useNonceElsewhere();
  network = "works";

  await step();
  await passTime(61_000);
  await step();
  expect(states()).toEqual(["superseded"]);
  expect(problems).toContain("foreign_transaction");

  await step();
  expect(states()).toEqual(["superseded", "succeeded"]);
  expect(await roundCount()).toBe(1n);
});

it("does not open a second round when a superseded transaction is mined after a reorganization", async () => {
  const before = await local.client.snapshot();
  network = "loses transactions";
  const step = startWorker(openMissingRound);
  await step();
  const superseded = broadcasts[0] ?? "0x";
  await useNonceElsewhere();
  network = "works";
  await step();
  await passTime(61_000);
  await step();
  await step();
  expect(states()).toEqual(["superseded", "succeeded"]);

  await local.client.revert({ id: before });
  await local.client.sendRawTransaction({ serializedTransaction: superseded });
  await local.client.mine({ blocks: 10 });
  expect(await roundCount()).toBe(1n);
  const sent = broadcasts.length;
  for (let i = 0; i < 4; i++) {
    await passTime(61_000);
    await step();
  }
  expect(await roundCount()).toBe(1n);
  expect(broadcasts).toHaveLength(sent);
  expect(problems).toContain("nonce_gap");
});

it("delays a call that the node cannot run, and goes on with the next one", async () => {
  // Code that is only an invalid opcode fails without a revert.
  const broken: Hex = "0x00000000000000000000000000000000000000fe";
  await local.client.setCode({ address: broken, bytecode: "0xfe" });
  const round = openRound(Math.floor(now() / 1000) + 7200);
  const invalid: Action = { ...round, key: "invalid", call: { to: broken, data: "0x", value: 0n } };
  const step = startWorker(async ({ isDelayed }) => (isDelayed("invalid") ? round : invalid));
  await step();
  await step();

  expect(events[0]).toMatch(/^rejected before sending: /);
  expect(await roundCount()).toBe(1n);
});

it("reports a wallet that cannot pay the value of a call", async () => {
  const { call } = openRound(0);
  const action = { key: "a", call: { ...call, value: 10n ** 30n }, doneErrors: [], urgent: false };
  await startWorker(async () => action)();

  expect(problems).toEqual(new Set(["gas_empty"]));
  expect(broadcasts).toEqual([]);
});

it("names the error of the contract and broadcasts nothing", async () => {
  const past = Math.floor(now() / 1000) - 60;
  await startWorker(async () => openRound(past))();

  expect(events).toEqual(["rejected before sending: BadSchedule"]);
  expect(broadcasts).toEqual([]);
});

it("keeps call data and signed bytes out of error texts", async () => {
  const chain = connect();
  const { call } = openRound(Math.floor(now() / 1000) + 7200);
  const fees = { maxFeePerGas: 1n, maxPriorityFeePerGas: 1n };
  const { signedBytes } = await chain.sign({ ...call, nonce: 0, gas: 500_000n, fees });

  const refused = await chain.broadcast(signedBytes).catch((error: unknown) => error);
  await local.stop();
  const unreachable = await Promise.all([
    chain.broadcast(signedBytes).catch((error: unknown) => error),
    chain.simulate(call, 1n).catch((error: unknown) => error),
  ]);

  for (const error of [refused, ...unreachable]) {
    expect(error).toBeInstanceOf(Error);
    const text = `${(error as Error).stack} ${JSON.stringify(error)} ${String((error as Error).cause)}`;
    expect(text).not.toContain(signedBytes.slice(2, 80));
    expect(text).not.toContain(call.data.slice(2, 80));
  }
});
