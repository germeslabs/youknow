import { setTimeout as sleep } from "node:timers/promises";

const MAX_DELAY_MS = 30_000;

export type Loop = {
  /** Starts no new step. Resolves when the step in flight has finished. */
  stop: () => Promise<void>;
};

/**
 * Repeats `step`, one at a time, with a pause of `intervalMs` in between. A failed step goes to `onError` and the
 * loop continues; the pause doubles with every failure in a row, up to 30 seconds.
 */
export function startLoop(options: {
  intervalMs: number;
  step: () => Promise<void>;
  onError: (error: unknown) => void;
}): Loop {
  const { intervalMs, step, onError } = options;
  const stopping = new AbortController();

  async function run(): Promise<void> {
    let failures = 0;
    while (!stopping.signal.aborted) {
      try {
        await step();
        failures = 0;
      } catch (error) {
        failures++;
        onError(error);
      }
      const pause = Math.min(intervalMs * 2 ** failures, MAX_DELAY_MS);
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
