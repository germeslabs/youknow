import type { Connection } from "#/ipc";
import { createFrameReader, encodeFrame } from "#/ipc";
import type { HostChannel } from "#/ipc/host";

/** An agent that the host has let in. It has to say within this time which profile it wants. */
export const HELLO_TIMEOUT_MS = 5_000;

type Agent = { receive: (message: Record<string, unknown>) => void; end: () => void };

/** The connections of the agents. The host owns the sockets and passes whole messages on, so these have no socket. */
export function createAgents({ call }: HostChannel) {
  const agents = new Map<string, Agent>();

  return {
    open: (connectionId: string): Connection => {
      let isOpen = true;
      const listeners: { data?: (bytes: Uint8Array) => void; close?: () => void } = {};
      const end = () => {
        if (!isOpen) return;
        isOpen = false;
        agents.delete(connectionId);
        listeners.close?.();
      };
      agents.set(connectionId, {
        receive: (message) => listeners.data?.(encodeFrame(message)),
        end,
      });
      return {
        send: (bytes) => {
          if (!isOpen) return;
          for (const message of createFrameReader()(bytes))
            void call("agent_send", { connectionId, message: message as Record<string, unknown> });
        },
        onData: (listener) => {
          listeners.data = listener;
        },
        onClose: (listener) => {
          listeners.close = listener;
        },
        close: () => {
          if (isOpen) void call("agent_close", { connectionId });
          end();
        },
      };
    },
    receive: (connectionId: string, message: Record<string, unknown>) =>
      agents.get(connectionId)?.receive(message),
    closed: (connectionId: string) => agents.get(connectionId)?.end(),
  };
}
