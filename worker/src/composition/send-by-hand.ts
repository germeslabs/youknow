import { setTimeout as sleep } from "node:timers/promises";
import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import type { LocalAccount } from "viem";
import { createSqliteForecasts } from "#/features/rounds/adapters/sqlite-forecasts";
import { createSettlementFee } from "#/features/rounds/adapters/viem-settlement-fee";
import { createManualWork } from "#/features/rounds/usecases/create-manual-work";
import { createViemWalletChain } from "#/features/transactions/adapters/viem-wallet-chain";
import { firstFees } from "#/features/transactions/domain/fees";
import type { ChainClient } from "#/platform/chain/client";
import { pythErrors } from "#/platform/chain/pyth-errors";
import { createRoundReader } from "#/platform/chain/read-rounds";
import type { createPrices } from "./prices";

const RECEIPT_POLL_MS = 1_000;

/**
 * Settles a round or reveals an entry from the wallet of a person. It does not go through the queue: that one belongs to
 * the two wallets of the worker, and this one sends a single transaction while somebody watches. Running it again is
 * harmless, because the contract accepts each of these calls only once.
 */
export async function sendByHand(deps: {
  command: "settle" | "reveal";
  id: bigint;
  deployment: Deployment;
  db: SqliteDatabase;
  client: ChainClient;
  account: LocalAccount;
  prices: Pick<ReturnType<typeof createPrices>, "load" | "findEvidence">;
  maxFeePerGas: bigint;
  print: (text: string) => void;
  waitMs?: number;
}): Promise<void> {
  const { command, id, deployment, db, client, account, prices, maxFeePerGas, print } = deps;
  const { chainId, abi } = deployment;
  // The public node of another chain would accept the questions and answer nonsense.
  if ((await client.getChainId()) !== chainId)
    throw new Error(`The node is not on chain ${chainId}`);

  const work = createManualWork({
    reader: createRoundReader(client),
    loadPrices: prices.load,
    findEvidence: prices.findEvidence,
    settlementFee: createSettlementFee(client),
    forecasts: createSqliteForecasts(db),
  });
  const { action, blockNumber } = await work[command](deployment, id);

  const errorAbi = [...youKnowMarketAbis[abi], ...pythErrors];
  const chain = createViemWalletChain({ client, chainId, account, errorAbi });
  const simulation = await chain.simulate(action.call, blockNumber);
  if ("unfunded" in simulation) throw new Error(`${account.address} has not enough ETH`);
  if ("rejectedWith" in simulation) {
    throw new Error(`The contract refuses: ${simulation.rejectedWith}. Nothing was sent`);
  }
  const { baseFee } = await chain.latestBlock();
  const fees = firstFees({ baseFee, priorityFee: await chain.priorityFee() }, maxFeePerGas);
  if (!fees) throw new Error("The gas price is above MAX_FEE_GWEI. Nothing was sent");
  const nonce = await chain.transactionCount("pending");
  const gas = simulation.gas + simulation.gas / 4n;
  const { signedBytes, hash } = await chain.sign({ ...action.call, nonce, gas, fees });

  print(`Sending ${hash}`);
  // The node may have taken the transaction in spite of an error. The receipt tells.
  const problem = await chain.broadcast(signedBytes).then(
    () => undefined,
    (error: unknown) => (error instanceof Error ? error.message : "unknown error"),
  );
  const deadline = Date.now() + (deps.waitMs ?? 60_000);
  while (Date.now() < deadline) {
    const receipt = await chain.receipt(hash).catch(() => undefined);
    if (receipt?.succeeded) return print(`Done: ${command} ${id} on ${deployment.market}`);
    if (receipt) {
      throw new Error("The transaction was reverted. The worker may have been faster: look again");
    }
    await sleep(RECEIPT_POLL_MS);
  }
  throw new Error(
    `No receipt of ${hash} yet. ${problem ? `The node said: ${problem}. ` : ""}Look it up before you try again`,
  );
}
