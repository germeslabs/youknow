import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { createChainClient, withSignal } from "./client";

it("cancels a request to a node that does not answer", async () => {
  let closed = 0;
  const deadline = new AbortController();
  const server = createServer((request) => {
    request.socket.on("close", () => closed++);
    // Not earlier: a busy machine may need a while to connect.
    deadline.abort(new Error("too late"));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const client = withSignal(createChainClient(`http://127.0.0.1:${port}`), deadline.signal);

  const startedAt = Date.now();
  await expect(client.getBlock()).rejects.toThrow();
  expect(Date.now() - startedAt).toBeLessThan(2_000);
  await expect.poll(() => closed).toBe(1);

  server.close();
});
