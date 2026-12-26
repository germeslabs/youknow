import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as pause } from "node:timers/promises";
import type { Connection } from "#/ipc";
import { createMarketClient } from "#/market/public/market-client";
import { createForecastCalls } from "#/market/service/forecast-client";
import { createPurchaseClient } from "#/market/service/purchase-client";
import { BASE_SEPOLIA_RPC } from "#/security/network";
import { toTypedData } from "#/security/typed-data";
import { openChainReader } from "#/wallet/blockchain/chain-reader";
import { createAccountReader, createSigner } from "#/wallet/providers/coinbase";
import { createOpenForecast } from "./open-forecast";
import { createParts } from "./parts";
import { startService } from "./service";

/**
 * The wallet service. The native host starts it and speaks with it over stdin and stdout, see `src/ipc/host`. Nothing else
 * may write to stdout. When the host is gone, stdin ends and so does this process.
 */
const host: Connection = {
  send: (bytes) => void process.stdout.write(bytes),
  onData: (listener) => void process.stdin.on("data", listener),
  onClose: (listener) => {
    process.stdin.once("close", listener);
    // A write to a host that is gone. Without a listener it would be thrown.
    process.stdout.once("error", listener);
  },
  close: () => void process.stdin.destroy(),
};

const clock = { now: () => BigInt(Math.floor(Date.now() / 1000)) };
// The app has already made this folder for this user alone, and its settings are in it.
const folder = join(homedir(), ".youknow");
mkdirSync(folder, { recursive: true, mode: 0o700 });

const chain = openChainReader({ rpcUrl: BASE_SEPOLIA_RPC, clock });
const market = { ...createPurchaseClient(), ...createForecastCalls() };
const parts = createParts({
  folder,
  chain,
  rules: createMarketClient(),
  market,
  provider: (host) => ({
    ...createAccountReader({ host }),
    ...createSigner({ host, toTypedData }),
  }),
  openForecast: (known) => createOpenForecast({ market, chain, ...known }),
  clock,
  // Resolves early when the signal fires.
  wait: (seconds, signal) =>
    pause(seconds * 1000, undefined, { signal }).then(
      () => {},
      () => {},
    ),
  // Turned on by the result of W02 and nothing else.
  hasTestSignature: false,
});
startService(host, parts, () => process.exit());
