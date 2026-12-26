import { homedir } from "node:os";
import { posix } from "node:path";

/** Where the desktop service is and as whom this process introduces itself. Nothing here is secret or gives a right. */
export type Launch = { installationId: string; profileId: string };

/** Made by the desktop app, see `launch_profile` in `desktop/src-tauri/src/settings.rs`. */
const profilePattern = /^([0-9a-f]{32})-([0-9a-zA-Z_-]{1,64})$/;

/**
 * The only launch arguments are `--profile <value>`. Undefined for anything else: the server then offers only the public
 * reads. Not from the environment, because agent clients do not pass it on.
 */
export function readLaunch(args: readonly string[]): Launch | undefined {
  const [name, value, ...rest] = args;
  if (name !== "--profile" || value === undefined || rest.length > 0) return undefined;
  const [, installationId, profileId] = profilePattern.exec(value) ?? [];
  return installationId && profileId ? { installationId, profileId } : undefined;
}

/** The address that `desktop/crates/ipc/src/endpoint.rs` listens on. Never a port, which any web page could reach. */
export const serviceAddress = (
  { installationId }: Launch,
  { platform = process.platform, home = homedir() }: { platform?: string; home?: string } = {},
) =>
  platform === "win32"
    ? `\\\\.\\pipe\\youknow-wallet-${installationId}`
    : posix.join(home, ".youknow/run", `${installationId}.sock`);
