import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createLoops } from "#/composition/loops";
import { createSenderStep } from "#/composition/sender-step";
import { checkMarket } from "#/platform/chain/check-market";
import { createChainClient } from "#/platform/chain/client";
import { createLogger } from "#/platform/logging/logger";
import { createProblems } from "#/platform/problems/create-problems";
import { CHAIN_ID, type LocalChain, organizer, relayer, startLocalChain } from "./local-chain";

let local: LocalChain;
let market: Deployment;
let lines: string[];
const logger = createLogger({ stream: { write: (line: string) => void lines.push(line) } });
const signal = new AbortController().signal;
const wallets = { organizer: organizer.address, relayer: relayer.address };

beforeEach(async () => {
  lines = [];
  local = await startLocalChain();
  market = {
    chainId: CHAIN_ID,
    market: local.market.address,
    abi: 1,
    deployBlock: 1,
    usdc: local.usdc.address,
    priceSource: local.priceSource.address,
  };
}, 20_000);
afterEach(() => local.stop());

it("compares the wallets and addresses with the deployed contract", async () => {
  const client = createChainClient(local.url);
  await checkMarket({ client, logger, market, wallets }, signal);

  const swapped = { organizer: relayer.address, relayer: organizer.address };
  await expect(checkMarket({ client, logger, market, wallets: swapped }, signal)).rejects.toThrow(
    /organizer\(\) is .*relayer\(\) is /,
  );
  const notMarket = { ...market, market: local.usdc.address };
  await expect(checkMarket({ client, logger, market: notMarket, wallets }, signal)).rejects.toThrow(
    "is not a market",
  );
});

it("sends through the connected queue only under the lease, and logs the result", async () => {
  const db = openDatabase();
  const client = createChainClient(local.url);
  const sending = { accounts: { organizer, relayer }, market, maxFeePerGas: 100n * 10n ** 9n };
  const nonce = () => client.getTransactionCount({ address: relayer.address });
  const step = createSenderStep({
    db,
    client,
    logger,
    problems: createProblems({ db, logger, now: Date.now }),
    sending,
    account: relayer,
    chooseAction: async () => ({
      key: "test:1",
      call: { to: relayer.address, data: "0x", value: 0n },
      doneErrors: [],
      urgent: false,
    }),
  });

  await step({ holdsLease: () => false }).catch(() => {});
  expect(await nonce()).toBe(0);

  await step({ holdsLease: () => true });
  expect(await nonce()).toBe(1);
  expect(lines.join()).toContain("transaction: succeeded");
  db.close();
});

it("sends nothing from the real loops when the series is off and there are no rounds", async () => {
  const db = openDatabase();
  const client = createChainClient(local.url);
  const sending = { accounts: { organizer, relayer }, market, maxFeePerGas: 100n * 10n ** 9n };
  const before = await client.getTransactionCount({ address: organizer.address });
  for (const { step } of createLoops({
    db,
    client,
    logger,
    deployments: [market],
    current: market,
    configured: [market],
    pythApiKey: undefined,
    sending,
  })) {
    await step({ holdsLease: () => true });
  }
  expect(await client.getTransactionCount({ address: organizer.address })).toBe(before);
  expect(db.prepare("SELECT count(*) AS n FROM transactions").get()?.n).toBe(0);
  db.close();
});
