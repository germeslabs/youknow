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
    configured: [market],
    pythApiKey: undefined,
  };
  const names = (loops: ReturnType<typeof createLoops>) => loops.map((loop) => loop.name);

  expect(names(createLoops(deps))).toEqual(["events", "prices", "payments"]);
  expect(names(createLoops({ ...deps, sending }))).toEqual([
    "events",
    "prices",
    "payments",
    "organizer",
    "relayer",
  ]);
  // One market has no contract yet.
  expect(names(createLoops({ ...deps, deployments: [] }))).toEqual([
    "events",
    "prices",
    "deployments",
    "payments",
  ]);
  db.close();
});
