import type { Connection } from "#/ipc";

/** Two ends of a connection in memory. Bytes arrive later, as in a real socket, and can be cut into pieces. */
export function connectionPair(chunkBytes = Number.POSITIVE_INFINITY): [Connection, Connection] {
  const ends = [createEnd(), createEnd()] as const;
  let isOpen = true;
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    queueMicrotask(() => {
      for (const end of ends) for (const listener of end.onClose) listener();
    });
  };
  const connect = (own: End, other: End): Connection => ({
    send: (bytes) => {
      if (!isOpen) throw new Error("The connection is closed");
      for (let at = 0; at < bytes.length; at += chunkBytes) {
        const chunk = bytes.slice(at, at + chunkBytes);
        queueMicrotask(() => {
          for (const listener of other.onData) listener(chunk);
        });
      }
    },
    onData: (listener) => own.onData.push(listener),
    onClose: (listener) => own.onClose.push(listener),
    close,
  });
  return [connect(ends[0], ends[1]), connect(ends[1], ends[0])];
}

type End = { onData: ((bytes: Uint8Array) => void)[]; onClose: (() => void)[] };
const createEnd = (): End => ({ onData: [], onClose: [] });
