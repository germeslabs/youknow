import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { deployments } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { privateKeyToAccount } from "viem/accounts";
import { createPrices } from "#/composition/prices";
import { sendByHand } from "#/composition/send-by-hand";
import { createSqliteRoundRequests } from "#/features/rounds/adapters/sqlite-round-requests";
import { parseTemplate, requestRound } from "#/features/rounds/usecases/request-round";
import { createChainClient } from "#/platform/chain/client";
import { loadConfig, loadSecrets } from "#/platform/config/config";
import { createLogger } from "#/platform/logging/logger";
import { createProblems } from "#/platform/problems/create-problems";

/** What a person runs in the worker's container, next to the running worker. See worker/README.md. */
const usage = `Usage:
  request-round <hour|demo> [--delay <seconds>] [--market <address>]
      Asks the running worker to open a round. By default it starts in 120 seconds on the current market.
  settle <round> [--market <address>]
  reveal <entry> [--market <address>]
      For an emergency: settles a round or reveals an entry when the worker does not. Signs with HELPER_PRIVATE_KEY, the
      key of any wallet with a little ETH that is not one of the worker's.`;

const print = (text: string) => process.stdout.write(`${text}\n`);

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { delay: { type: "string", default: "120" }, market: { type: "string" } },
  });
  const [command, subject, ...rest] = positionals;
  if (!subject || rest.length > 0) throw new Error(usage);
  if (command === "request-round") await request(subject, values.market, Number(values.delay));
  else if (command === "settle" || command === "reveal")
    await send(command, subject, values.market);
  else throw new Error(usage);
} catch (error) {
  let text = error instanceof Error ? error.message : String(error);
  for (const secret of loadSecrets()) text = text.replaceAll(secret, "[redacted]");
  process.stderr.write(`${text}\n`);
  process.exitCode = 1;
}

async function send(command: "settle" | "reveal", subject: string, market: string | undefined) {
  if (!/^[1-9]\d{0,17}$/.test(subject)) throw new Error(usage);
  const { helperKey, sqlitePath, rpcUrl, pythApiKey, maxFeePerGas } = loadConfig();
  const deployment = findMarket(market);
  if (!helperKey) throw new Error("HELPER_PRIVATE_KEY is not set. See worker/README.md");
  const db = openDatabase(sqlitePath);
  const client = createChainClient(rpcUrl);
  const logger = createLogger({ secrets: loadSecrets() });
  const problems = createProblems({ db, logger, now: Date.now });
  await sendByHand({
    command,
    id: BigInt(subject),
    deployment,
    db,
    client,
    account: privateKeyToAccount(helperKey),
    prices: createPrices({ db, client, logger, problems, deployments: [deployment], pythApiKey }),
    maxFeePerGas,
    print,
  });
  db.close();
}

async function request(template: string, market: string | undefined, delayS: number) {
  const deployment = findMarket(market);
  const { sqlitePath, rpcUrl } = loadConfig();
  const client = createChainClient(rpcUrl);
  const db = openDatabase(sqlitePath);
  const result = await requestRound({
    requests: createSqliteRoundRequests(db),
    deployment,
    template: parseTemplate(template),
    delayS,
    blockTime: async () => (await client.getBlock()).timestamp,
    now: Date.now,
    sleep: async (ms) => {
      await sleep(ms);
    },
    onQueued: (start) =>
      print(
        `Asked for a round at ${new Date(Number(start) * 1_000).toISOString()}. Waiting for the worker`,
      ),
  });
  db.close();
  if (!result) {
    throw new Error(
      `There is no answer yet, so it is unknown whether the round exists. Is the worker running, does it have keys, and can it read ${deployment.market}? The request stays. The worker finishes it when it can read the market, and opens nothing after the start`,
    );
  }
  if (result.state === "failed") throw new Error(`The round was not opened: ${result.reason}`);
  print(`Round ${result.roundId} is open on ${deployment.market}`);
}

function findMarket(address: string | undefined) {
  if (address === undefined) {
    if (deployments.current) return deployments.current;
    throw new Error("There is no current market in shared/src/deployments.json");
  }
  const deployment = deployments.all.find(({ market }) => market === address.toLowerCase());
  if (deployment) return deployment;
  throw new Error(`${address} is not in shared/src/deployments.json`);
}
