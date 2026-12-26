import type { Deployment } from "@youknow/shared";
import type { EventSource } from "../ports/event-source";
import type { EventStore } from "../ports/event-store";
import type { ReportProblemFn } from "../ports/problems";

/** 5 minutes on Base Sepolia. Its `safe` block was up to 129 seconds behind the latest one. */
const BLOCKS_PER_PART = 1_500;
const REREAD_EVERY_MS = 60_000;
/** After it come one more request timeout, 10 seconds, and the waits for a locked database. A step must end within 25. */
const LAST_PART_STARTS_MS = 9_000;
const BEHIND_AFTER_S = 60;

/** Returns the step of the loop `events`: it stores what is new and reads the last blocks again once a minute. */
export function createEventReader(deps: {
  source: EventSource;
  store: EventStore;
  /** Read in every step, because it can grow. */
  deployments: readonly Deployment[];
  reportProblem: ReportProblemFn;
  /** Called when one deployment fails and the step goes on with the others. */
  onError: (error: unknown, market: string) => void;
  /** Milliseconds since 1970. */
  now: () => number;
}): () => Promise<void> {
  const { source, store, deployments, reportProblem, onError, now } = deps;
  const rereadAt = new Map<Deployment, number>();

  async function read(deployment: Deployment): Promise<void> {
    const startedAt = now();
    const latest = await source.getLatestBlock();
    reportProblem("rpc_behind", deployment.market, isBehind(latest.time));

    const cursor = store.loadCursor(deployment);
    // Another node answered before and knows more. This one may show transactions in blocks that no longer count.
    // Or the chain was reorganized, so the end is read again as soon as a node has reached the cursor.
    if (cursor && latest.number < cursor.blockNumber) {
      rereadAt.delete(deployment);
      return;
    }
    const isRereadDue = startedAt - (rereadAt.get(deployment) ?? -Infinity) >= REREAD_EVERY_MS;
    const next = cursor ? cursor.blockNumber + 1 : deployment.deployBlock;
    let cursorBlock = cursor?.blockNumber;
    let from = isRereadDue ? Math.max(next - BLOCKS_PER_PART, deployment.deployBlock) : next;

    while (from <= latest.number) {
      if (now() - startedAt >= LAST_PART_STARTS_MS) return;
      const range = { from, to: Math.min(from + BLOCKS_PER_PART - 1, latest.number) };
      const events = await source.getEvents(deployment, range);
      store.replaceEvents(deployment, range, events, cursorBlock);
      cursorBlock = Math.max(cursorBlock ?? 0, range.to);
      // Not before the part is saved: a failed attempt must be repeated. And not after the later parts: they are new
      // blocks, and a slow node would never get past the old ones.
      if (isRereadDue) rereadAt.set(deployment, startedAt);
      from = range.to + 1;
    }
    store.saveCaughtUp(deployment, latest.time);
  }

  const isBehind = (time: number) => now() / 1_000 - time > BEHIND_AFTER_S;

  return async () => {
    // A copy: the list can grow while the step waits, and then not every market in it was tried.
    const markets = [...deployments];
    const failures: { market: string; error: unknown }[] = [];
    await Promise.all(
      markets.map(async (deployment) => {
        const { market } = deployment;
        try {
          await read(deployment).finally(() => {
            const caughtUpTo = store.loadCursor(deployment)?.caughtUpTo ?? 0;
            reportProblem("events_behind", market, isBehind(caughtUpTo));
          });
        } catch (error) {
          failures.push({ market, error });
        }
      }),
    );
    // One broken deployment must not slow down the others. When all fail, the loop has to know.
    if (failures.length > 0 && failures.length === markets.length) {
      throw new AggregateError(
        failures.map(({ error }) => error),
        "No market could be read",
      );
    }
    for (const { error, market } of failures) onError(error, market);
  };
}
