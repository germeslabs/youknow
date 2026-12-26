import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, vi } from "vitest";
import { serviceAddress } from "#/config/launch";
import { connectLocal } from "#/ipc/transport";
import { computer } from "../package/computer";

/** Made-up values in the places where an owner has the real ones. None may reach a model, a setting or a log. */
export const markers = {
  id: "ACCEPTANCE-MARKER-KEY-ID",
  key: "ACCEPTANCE-MARKER-API-KEY",
  wallet: "ACCEPTANCE-MARKER-WALLET-SECRET",
};

/** An owner with an empty home folder, a downloaded key file and Coinbase settings in the environment of the clients. */
export function createOwner() {
  // The temporary folder of macOS is so long that the address of the service would not fit into a Unix socket.
  const temporary = process.platform === "win32" ? tmpdir() : "/tmp";
  const home = realpathSync(mkdtempSync(join(temporary, "yk-")));
  const work = join(home, "work");
  const credentials = join(home, "Downloads");
  const roaming = join(home, "AppData/Roaming");
  const local = join(home, "AppData/Local");
  const codex = join(home, ".codex");
  for (const folder of [work, credentials, codex]) mkdirSync(folder);
  if (process.platform === "win32")
    for (const folder of [roaming, local]) mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(credentials, "cdp_api_key.json"),
    JSON.stringify({ id: markers.id, privateKey: markers.key }),
  );
  writeFileSync(join(credentials, "cdp_wallet_secret.txt"), markers.wallet);

  const env: Record<string, string> = {};
  // oxlint-disable-next-line node/no-process-env -- the programs need the system settings of this computer
  for (const [name, value] of Object.entries(process.env))
    // Not those of an agent that runs this test, nor its account.
    if (value !== undefined && !/^(ANTHROPIC|CLAUDE|CODEX|OPENAI|CDP|GITHUB|ACTIONS)/i.test(name))
      env[name] = value;
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    APPDATA: roaming,
    LOCALAPPDATA: local,
    // On Windows Codex does not look at the variables above for its folder.
    CODEX_HOME: codex,
    NO_PROXY: "127.0.0.1,localhost",
    // Neither updates nor statistics.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  });
  const secrets = {
    CDP_KEY_ID: markers.id,
    CDP_KEY_SECRET: markers.key,
    CDP_WALLET_SECRET: markers.wallet,
  };

  let app: ChildProcess | undefined;
  let launch: { installationId: string; profileId: string } | undefined;
  const settings = join(home, ".youknow/wallet.json");
  async function startApp() {
    app = spawn(computer.app, { env, stdio: ["ignore", "ignore", "inherit"] });
    await vi.waitFor(() => expect(existsSync(settings)).toBe(true), 60_000);
    const profile = JSON.parse(readFileSync(settings, "utf8")) as NonNullable<typeof launch>;
    launch = profile;
    await vi.waitFor(
      async () => {
        const connection = await connectLocal(serviceAddress(profile, { home }));
        connection?.close();
        expect(connection).toBeDefined();
      },
      { timeout: 60_000, interval: 250 },
    );
  }
  /** As in a crash: the app has no time to say goodbye. */
  async function killApp() {
    if (!app || app.exitCode !== null || app.signalCode !== null) return;
    const ended = once(app, "exit");
    app.kill("SIGKILL");
    await ended;
  }

  return {
    home,
    work,
    /** For Codex and Claude Code: an owner may have used the Coinbase CLI in the same terminal. */
    clientEnv: { ...env, ...secrets },
    startApp,
    killApp,
    /** What an agent client has to start: the program and its only option. */
    launch: () => [computer.agent, "--profile", `${launch?.installationId}-${launch?.profileId}`],
    /** Files outside the folder with the credentials that hold a marker. */
    leaks: () =>
      readdirSync(home, { recursive: true, withFileTypes: true })
        .filter((file) => file.isFile() && file.parentPath !== credentials)
        .map((file) => join(file.parentPath, file.name))
        .filter((file) => {
          const content = readFileSync(file);
          return Object.values(markers).some((marker) => content.includes(marker));
        }),
  };
}
