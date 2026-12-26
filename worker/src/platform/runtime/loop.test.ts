import { setTimeout as sleep } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { startLoop } from "./loop";

it("continues after a failed step", async () => {
  const onError = vi.fn();
  const step = vi.fn(async () => {});
  step.mockRejectedValueOnce(new Error("node is down"));
  const loop = startLoop({ intervalMs: 1, step, onError });

  await vi.waitFor(() => expect(step.mock.calls.length).toBeGreaterThan(2));
  await loop.stop();

  expect(onError).toHaveBeenCalledExactlyOnceWith(new Error("node is down"));
});

it("waits for the step in flight, then starts no other", async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const step = vi.fn(() => promise);
  const loop = startLoop({ intervalMs: 1, step, onError: vi.fn() });
  let stopped = false;
  const stopping = loop.stop().then(() => {
    stopped = true;
  });

  await sleep(10);
  expect(stopped).toBe(false);

  resolve();
  await stopping;
  await sleep(10);
  expect(step).toHaveBeenCalledTimes(1);
});
