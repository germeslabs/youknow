import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ok, refuse } from "#/contracts/public";
import type { WalletService } from "#/contracts/service";
import type { Connection } from "#/ipc";
import { connectLocal, createServiceLink } from "#/ipc/transport";
import { serveAgent } from "#/wallet/service/serve-agent";
import { connectionPair } from "#test/connection";
import { fakeBind, fakeWalletService, profileKey } from "#test/fakes";

const { installationId, profileId } = profileKey;
const profile = { installationId, profileId };

/** A desktop app that can be closed and opened. */
function desktop(service: Partial<WalletService> = {}) {
  const ends: Connection[] = [];
  let isRunning = true;
  const connect = vi.fn(async () => {
    if (!isRunning) return undefined;
    const [agentEnd, serviceEnd] = connectionPair();
    serveAgent(serviceEnd, { bind: fakeBind(), service: fakeWalletService(service) });
    ends.push(serviceEnd);
    return agentEnd;
  });
  return {
    connect,
    open: () => {
      isRunning = true;
    },
    quit: async () => {
      isRunning = false;
      for (const end of ends.splice(0)) end.close();
      await new Promise((resolve) => setTimeout(resolve));
    },
  };
}

describe("the link to the service", () => {
  it("shares one connection between calls that come together", async () => {
    const app = desktop();
    const link = createServiceLink(profile, app.connect);
    const answers = await Promise.all([
      link.call("setup_wallet", {}),
      link.call("setup_wallet", {}),
      link.call("get_wallet", {}),
    ]);
    expect(answers.map((answer) => answer.ok)).toEqual([true, true, true]);
    expect(app.connect).toHaveBeenCalledTimes(1);
  });

  it("works again after the owner has opened the app, without a restart of the agent", async () => {
    const app = desktop();
    const link = createServiceLink(profile, app.connect);
    await app.quit();
    expect(await link.call("setup_wallet", {})).toEqual(refuse("service_unavailable"));
    app.open();
    expect(await link.call("setup_wallet", {})).toEqual(ok({ state: "unconfigured" }));
    await app.quit();
    expect(await link.call("setup_wallet", {})).toEqual(refuse("service_unavailable"));
    app.open();
    expect(await link.call("setup_wallet", {})).toEqual(ok({ state: "unconfigured" }));
  });

  it("introduces itself again after a change of the profile, but only once", async () => {
    const setup_wallet = vi
      .fn<WalletService["setup_wallet"]>()
      .mockResolvedValueOnce(ok({ state: "unconfigured" }))
      .mockResolvedValueOnce(refuse("unbound"))
      .mockResolvedValueOnce(ok({ state: "ready" }))
      .mockResolvedValue(refuse("unbound"));
    const app = desktop({ setup_wallet });
    const link = createServiceLink(profile, app.connect);
    await link.call("setup_wallet", {});
    expect(await link.call("setup_wallet", {})).toEqual(ok({ state: "ready" }));
    expect(app.connect).toHaveBeenCalledTimes(2);

    expect(await link.call("setup_wallet", {})).toEqual(refuse("unbound"));
    expect(setup_wallet).toHaveBeenCalledTimes(5);
  });

  it("does not repeat a call that the service refuses to an unknown process", async () => {
    const app = desktop();
    const link = createServiceLink({ ...profile, profileId: "seller" }, app.connect);
    expect(await link.call("setup_wallet", {})).toEqual(refuse("unbound"));
    expect(app.connect).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a purchase whose answer was lost", async () => {
    const buy_forecast = vi.fn<WalletService["buy_forecast"]>(() => new Promise(() => {}));
    const app = desktop({ buy_forecast });
    const link = createServiceLink(profile, app.connect);
    const answer = link.call("buy_forecast", {
      entry: `84532/0x${"0a".repeat(20)}/7`,
      maxPrice: "1",
    });
    await vi.waitFor(() => expect(buy_forecast).toHaveBeenCalled());
    await app.quit();
    app.open();
    expect(await answer).toEqual(refuse("pending_verification"));
    expect(buy_forecast).toHaveBeenCalledTimes(1);
  });

  it("stays closed", async () => {
    const app = desktop();
    const link = createServiceLink(profile, app.connect);
    link.close();
    expect(await link.call("setup_wallet", {})).toEqual(refuse("service_unavailable"));
    expect(app.connect).not.toHaveBeenCalled();
  });
});

describe("the socket or pipe of this system", () => {
  // The temporary folder of macOS is so long that the path of a socket in it does not fit.
  const folder = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "yk-"));
  const address =
    process.platform === "win32" ? `\\\\.\\pipe\\yk-${process.pid}` : join(folder, "a.sock");
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("gives nothing when nobody listens", async () => {
    expect(await connectLocal(`${address}-absent`)).toBeUndefined();
  });

  it("carries bytes both ways and reports the end", async () => {
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
      sockets.push(socket);
      socket.on("data", (bytes) => socket.write(bytes));
      socket.on("error", () => {});
    });
    await new Promise<void>((resolve) => server.listen(address, resolve));

    const connection = await connectLocal(address);
    if (!connection) throw new Error("No connection");
    const received = new Promise((resolve) => connection.onData(resolve));
    const closed = new Promise<void>((resolve) => connection.onClose(resolve));
    connection.send(Uint8Array.of(1, 2, 3));
    expect(await received).toEqual(Buffer.from([1, 2, 3]));
    for (const socket of sockets) socket.destroy();
    await closed;
    expect(() => connection.send(Uint8Array.of(1))).toThrow("closed");
    server.close();
  });
});
