/** A frame is the length of its text in 4 bytes, big-endian, and then JSON in UTF-8. */
export const MAX_FRAME_BYTES = 64 * 1024;
const LENGTH_BYTES = 4;

export function encodeFrame(message: unknown, maxBytes: number = MAX_FRAME_BYTES): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(message));
  if (text.length > maxBytes) throw new Error("The IPC message is too large");
  const frame = new Uint8Array(LENGTH_BYTES + text.length);
  new DataView(frame.buffer).setUint32(0, text.length);
  frame.set(text, LENGTH_BYTES);
  return frame;
}

/**
 * Collects bytes into messages. Throws on an empty or oversized frame and on text that is not JSON: the connection has to
 * be closed then, because the place of the next frame is unknown or the other side cannot be trusted.
 */
export function createFrameReader(
  maxBytes: number = MAX_FRAME_BYTES,
): (bytes: Uint8Array) => unknown[] {
  let rest = new Uint8Array();
  return (bytes) => {
    const joined = new Uint8Array(rest.length + bytes.length);
    joined.set(rest);
    joined.set(bytes, rest.length);
    rest = joined;
    const messages: unknown[] = [];
    while (rest.length >= LENGTH_BYTES) {
      const length = new DataView(rest.buffer, rest.byteOffset).getUint32(0);
      // Checked before the text arrives, so that nobody can make us collect gigabytes.
      if (length === 0 || length > maxBytes) throw new Error("The IPC frame has a wrong length");
      if (rest.length < LENGTH_BYTES + length) break;
      messages.push(parse(rest.subarray(LENGTH_BYTES, LENGTH_BYTES + length)));
      rest = rest.slice(LENGTH_BYTES + length);
    }
    return messages;
  };
}

function parse(text: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(text));
  } catch {
    // The original error quotes the text.
    throw new Error("The IPC frame is not JSON");
  }
}
