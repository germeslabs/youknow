import { createConnection } from "node:net";
import { refuse, type Result, type WalletTool } from "#/contracts/public";
import { connectIpc, type Connection, type IpcClient } from "./client";
import type { IpcPayload, IpcResult } from "./protocol";

const CONNECT_TIMEOUT_MS = 3000;

/** A connection to the Unix socket or the named pipe of the service. Undefined when nobody listens there. */
export const connectLocal = (address: string) =>
  new Promise<Connection | undefined>((resolve) => {
    const socket = createConnection(address);
    const giveUp = () => {
      socket.destroy();
      resolve(undefined);
    };
    const timer = setTimeout(giveUp, CONNECT_TIMEOUT_MS);
    socket.once("error", giveUp);
    socket.once("connect", () => {
      clearTimeout(timer);
      // An error is always followed by "close", which is all the client needs.
      socket.on("error", () => {});
      // An idle connection must not keep the process alive after the agent client has gone.
      socket.unref();
      resolve({
        send: (bytes) => {
          if (!socket.writable) throw new Error("The connection is closed");
          socket.write(bytes);
        },
        onData: (listener) => socket.on("data", listener),
        onClose: (listener) => socket.once("close", listener),
        close: () => socket.destroy(),
      });
    });
    socket.once("close", () => clearTimeout(timer));
  });

/** The way to the service for the whole life of this process. */
export type ServiceLink = {
  /** Never throws. `service_unavailable` while the desktop app is closed, and it works again once the app is open. */
  call: <Op extends WalletTool>(
    op: Op,
    payload: IpcPayload<Op>,
    signal?: AbortSignal,
  ) => Promise<Result<IpcResult<Op>>>;
  close: () => void;
};

/** Connects with the first call and again after a loss, so that a restart of the app needs no restart of the agent. */
export function createServiceLink(
  profile: { installationId: string; profileId: string },
  connect: () => Promise<Connection | undefined>,
): ServiceLink {
  let current: Promise<Result<IpcClient>> | undefined;
  let isClosed = false;

  async function open(forget: () => void): Promise<Result<IpcClient>> {
    const connection = await connect();
    if (!connection) return refuse("service_unavailable");
    connection.onClose(forget);
    const client = await connectIpc(connection, profile);
    if (client.ok && isClosed) client.value.close();
    return client;
  }

  /** Calls that come together share one connection. */
  function getClient(): Promise<Result<IpcClient>> {
    if (current) return current;
    const forget = () => {
      if (current === opened) current = undefined;
    };
    const opened: Promise<Result<IpcClient>> = open(forget).then((client) => {
      if (!client.ok) forget();
      return client;
    });
    current = opened;
    return opened;
  }

  return {
    call: async (op, payload, signal) => {
      const attempt = async () => {
        if (isClosed) return refuse("service_unavailable");
        const client = await getClient();
        if (!client.ok) return client;
        const result = await client.value.call(op, payload, signal);
        // The profile has changed. This connection stays unbound for good.
        if (!result.ok && result.error.code === "unbound") client.value.close();
        return result;
      };
      const known = current;
      const result = await attempt();
      // Introduce ourselves again, once. Safe also for a purchase: `unbound` means that nothing was started.
      const isOutdated = known !== undefined && !result.ok && result.error.code === "unbound";
      if (!isOutdated) return result;
      if (current === known) current = undefined;
      return attempt();
    },
    close: () => {
      isClosed = true;
      void current?.then((client) => client.ok && client.value.close());
    },
  };
}
