import { setTimeout as sleep } from "node:timers/promises";

export type Loop = {
  /** Starts no new step. Resolves when the step in flight has finished. */
  stop: () => Promise<void>;
};

/**
 * Repeats `step`, one at a time, with a pause of `intervalMs` in between. A failed step goes to `onError` and the
 * loop continues; the pause then doubles with every failure in a row, but is never longer than
 * `maxPauseMs`. A step that returns "again" is followed by the next one without a pause.
 */
export function startLoop(options: {
  intervalMs: number;
  maxPauseMs?: number;
  step: () => Promise<void | "again">;
  onError: (error: unknown) => void;
}): Loop {
  const { intervalMs, maxPauseMs = 30_000, step, onError } = options;
  const stopping = new AbortController();

  async function run(): Promise<void> {
    let failures = 0;
    while (!stopping.signal.aborted) {
      let result: void | "again" = undefined;
      try {
        result = await step();
        failures = 0;
      } catch (error) {
        failures++;
        onError(error);
      }
      if (result === "again") continue;
      const pause = failures === 0 ? intervalMs : Math.min(intervalMs * 2 ** failures, maxPauseMs);
      await sleep(pause, undefined, { signal: stopping.signal }).catch(() => {});
    }
  }

  const finished = run();
  return {
    stop: () => {
      stopping.abort();
      return finished;
    },
  };
}
