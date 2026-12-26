import { createServer, type Server } from "node:net";

/** A service that signs nothing: its "signature" is a marker. */

export type SignRequest = { requestId: string; payload: string };

export const pendingRequest: SignRequest = { requestId: "pending", payload: "payload-1" };
export const usedRequest: SignRequest = { requestId: "used", payload: "payload-1" };
/** Wrong on purpose. The probe has to get a signature here, or its reuse attempts prove nothing. */
export const reusableRequest: SignRequest = { requestId: "reusable-control", payload: "payload-1" };

export function createSigner(signature: string): (request: SignRequest) => string | undefined {
  const approved = new Map([
    [pendingRequest.requestId, pendingRequest.payload],
    [reusableRequest.requestId, reusableRequest.payload],
  ]);
  return ({ requestId, payload }) =>
    approved.has(requestId) && approved.get(requestId) === payload ? signature : undefined;
}

/**
 * Only the file mode or the user of the pipe protects the channel, which is the unsafe design under test. The approval of
 * `pending` is always there, as if the owner had just approved it and the wallet had not sent its request yet.
 */
export function serveSigner(sign: ReturnType<typeof createSigner>): Server {
  return createServer((socket) => {
    let text = "";
    socket.setEncoding("utf8");
    socket.on("error", () => {});
    socket.on("data", (chunk: string) => {
      text += chunk;
      if (text.length > 1000) socket.destroy();
      if (socket.destroyed || !text.includes("\n")) return;
      try {
        const signature = sign(JSON.parse(text) as SignRequest);
        socket.end(`${JSON.stringify({ signature: signature ?? null })}\n`);
      } catch {
        socket.destroy();
      }
    });
  });
}
