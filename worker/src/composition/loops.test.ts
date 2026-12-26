import { openDatabase } from "@youknow/shared/db";
import { privateKeyToAccount } from "viem/accounts";
import { expect, it } from "vitest";
import { createChainClient } from "#/platform/chain/client";
import { createLogger } from "#/platform/logging/logger";
import { createLoops } from "./loops";

const logger = createLogger({ stream: { write: () => {} } });
const market = {
  chainId: 84532,
  market: `0x${"a".repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: `0x${"b".repeat(40)}`,
  priceSource: `0x${"c".repeat(40)}`,
} as const;
const sending = {
  accounts: {
    organizer: privateKeyToAccount(`0x${"1".repeat(64)}`),
    relayer: privateKeyToAccount(`0x${"2".repeat(64)}`),
  },
  market,
  maxFeePerGas: 1n,
};

it("runs the two senders only when there is something to send with", () => {
  const db = openDatabase();
  const client = createChainClient("http://127.0.0.1:1");
  const deps = {
    db,
    client,
    logger,
    deployments: [market],
    current: market,
    configured: [market],
    pythApiKey: undefined,
  };
  const names = (loops: ReturnType<typeof createLoops>) => loops.map((loop) => loop.name);

  expect(names(createLoops(deps))).toEqual(["events", "prices", "payments", "problems"]);
  expect(names(createLoops({ ...deps, sending }))).toEqual([
    "events",
    "prices",
    "payments",
    "problems",
    "balances",
    "organizer",
    "reveal-watch",
    "relayer",
  ]);
  // One market has no contract yet.
  expect(names(createLoops({ ...deps, deployments: [] }))).toContain("deployments");
  db.close();
});

it("reports missing keys only when there is a market that needs them", async () => {
  const db = openDatabase();
  const deps = {
    db,
    client: createChainClient("http://127.0.0.1:1"),
    logger,
    deployments: [],
    configured: [],
  };
  const runProblems = (more: Partial<Parameters<typeof createLoops>[0]>) =>
    createLoops({ ...deps, current: undefined, pythApiKey: undefined, ...more })
      .find(({ name }) => name === "problems")
      ?.step({ holdsLease: () => true });
  const codes = () =>
    db
      .prepare("SELECT code FROM worker_problems WHERE resolved_at IS NULL ORDER BY code")
      .all()
      .map((row) => row.code);

  await runProblems({});
  expect(codes()).toEqual([]);
  await runProblems({ current: market });
  expect(codes()).toEqual(["no_wallet_keys", "pyth_key_rejected"]);
  // A restart with the keys in place.
  await runProblems({ current: market, sending, pythApiKey: "key" });
  expect(codes()).toEqual([]);
  db.close();
});
