import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { ApiKeySecret } from "#/contracts/service";
import { NO_CONFIG } from "./release";

const CDP_URL = "https://api.cdp.coinbase.com/platform/v2";

/**
 * The whole environment of the child. It is built from nothing, so a proxy, a debug flag, `NODE_OPTIONS` or a login of
 * another CLI profile cannot get in. The Wallet Secret has no place here: the type does not carry it.
 *
 * The CLI looks for a missing Wallet Secret in the keychain under the name of its environment, whatever the settings
 * folder is. A new random name each time finds nothing. The prefix `live-` selects Coinbase's production address.
 */
export function childEnvironment(
  { keyId, keySecret }: ApiKeySecret,
  folder: string,
  { platform, systemRoot }: { platform: NodeJS.Platform; systemRoot: string | undefined },
): Record<string, string> {
  const nowhere = join(folder, NO_CONFIG);
  return {
    HOME: nowhere,
    CDP_CONFIG_DIR: nowhere,
    CDP_ENV: `live-youknow-${randomBytes(8).toString("hex")}`,
    CDP_URL,
    CDP_KEY_ID: keyId,
    CDP_KEY_SECRET: keySecret,
    CDP_NO_HISTORY: "1",
    CDP_NO_UPDATE_CHECK: "1",
    // Without it Windows cannot open a network connection.
    ...(platform === "win32" && systemRoot !== undefined && { SystemRoot: systemRoot }),
  };
}

/** Node lets the child read its own files and use the network. It cannot write a file or start a program. */
export const childArguments = (folder: string) => [
  "--permission",
  "--allow-net",
  `--allow-fs-read=${folder}`,
  join(folder, "dist", "index.js"),
  "mcp",
];
