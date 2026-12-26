import { deployments } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { privateKeyToAccount } from "viem/accounts";
import { createLoops } from "#/composition/loops";
import { runWorker } from "#/composition/run-worker";
import { checkDeployments } from "#/platform/chain/check-deployments";
import { checkMarket } from "#/platform/chain/check-market";
import { createChainClient } from "#/platform/chain/client";
import { loadConfig, loadSecrets } from "#/platform/config/config";
import { createLogger } from "#/platform/logging/logger";

const secrets = loadSecrets();
let logger = createLogger({ secrets });
let exitCode = 1;

// Also catches rejected promises nobody waits for. Node would print them past the logger, keys included.
process.on("uncaughtException", (error) => {
  logger.error({ err: error }, "unexpected error");
  process.exit(1);
});

try {
  const config = loadConfig();
  logger = createLogger({ level: config.logLevel, secrets });

  const { walletKeys, maxFeePerGas } = config;
  const accounts = walletKeys && {
    organizer: privateKeyToAccount(walletKeys.organizer),
    relayer: privateKeyToAccount(walletKeys.relayer),
  };
  const market = deployments.current;
  if (!accounts) {
    // Normal before the first deployment. After it nobody settles rounds or sends payments.
    if (market) logger.error({ problem: "no_wallet_keys" }, "no wallet keys, sending nothing");
    else logger.warn("no wallet keys, sending no transactions");
  }

  if (market && !config.pythApiKey) {
    logger.error({ problem: "pyth_key_rejected" }, "no Pyth key, rounds cannot be settled");
  }

  const stop = new AbortController();
  process.once("SIGTERM", () => stop.abort());
  process.once("SIGINT", () => stop.abort());

  const client = createChainClient(config.rpcUrl);
  const usable = await checkDeployments({ client, logger, deployments }, stop.signal);
  if (market) {
    const wallets = accounts && {
      organizer: accounts.organizer.address,
      relayer: accounts.relayer.address,
    };
    await checkMarket({ client, logger, market, ...(wallets ? { wallets } : {}) }, stop.signal);
  }

  const db = openDatabase(config.sqlitePath);
  const { series } = config;
  const sending = accounts && market && { accounts, market, maxFeePerGas };
  if (series && sending) logger.info({ lastStart: String(series.lastStart) }, "opening rounds");
  else if (series) logger.error("the series is on, but there is no market or no key to open with");
  const loops = createLoops({
    db,
    client,
    logger,
    deployments: usable,
    configured: deployments.all,
    pythApiKey: config.pythApiKey,
    ...(series ? { series } : {}),
    ...(sending ? { sending } : {}),
  });
  const result = await runWorker({ db, logger, loops }, stop.signal);
  db.close();

  if (result === "stopped") {
    logger.info("stopped");
    exitCode = 0;
  } else {
    logger.error({ reason: result }, "stopped with a failure");
  }
} catch (error) {
  logger.error({ err: error }, "worker failed");
}

// A step that hangs would keep the process alive. Docker starts it again after a failure.
process.exit(exitCode);
