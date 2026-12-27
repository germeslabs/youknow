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

it("retries after `maxPauseMs` at the latest, also when the usual pause is longer", async () => {
  const step = vi.fn(async () => {});
  step.mockRejectedValueOnce(new Error("locked"));
  const loop = startLoop({ intervalMs: 60_000, maxPauseMs: 1, step, onError: vi.fn() });

  await vi.waitFor(() => expect(step).toHaveBeenCalledTimes(2));
  await sleep(20);
  expect(step).toHaveBeenCalledTimes(2);
  await loop.stop();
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

it("starts the next step without a pause when a step asks for it", async () => {
  const step = vi.fn(async (): Promise<void | "again"> => {});
  step.mockResolvedValueOnce("again").mockResolvedValueOnce("again");
  const loop = startLoop({ intervalMs: 60_000, step, onError: vi.fn() });

  await vi.waitFor(() => expect(step).toHaveBeenCalledTimes(3));
  await sleep(20);
  expect(step).toHaveBeenCalledTimes(3);
  await loop.stop();
});
