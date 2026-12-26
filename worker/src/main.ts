import { deployments } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { createLoops } from "#/composition/loops";
import { runWorker } from "#/composition/run-worker";
import { checkDeployments } from "#/platform/chain/check-deployments";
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

  if (!config.walletKeys) logger.warn("no wallet keys, sending no transactions");

  const stop = new AbortController();
  process.once("SIGTERM", () => stop.abort());
  process.once("SIGINT", () => stop.abort());

  const client = createChainClient(config.rpcUrl);
  await checkDeployments({ client, logger, deployments: deployments.all }, stop.signal);

  const db = openDatabase(config.sqlitePath);
  const loops = createLoops({ db, client, logger, deployments: deployments.all });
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
