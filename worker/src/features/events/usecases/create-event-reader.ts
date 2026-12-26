import type { Deployment } from "@youknow/shared";
import type { EventSource } from "../ports/event-source";
import type { EventStore } from "../ports/event-store";
import type { ReportProblemFn } from "../ports/problems";

/** 5 minutes on Base Sepolia. Its `safe` block was up to 129 seconds behind the latest one. */
const BLOCKS_PER_PART = 1_500;
const REREAD_EVERY_MS = 60_000;
/** The last part may take one more request timeout, 10 seconds. A step must end within 25. */
const LAST_PART_STARTS_MS = 12_000;
const BEHIND_AFTER_S = 60;

/** Returns the step of the loop `events`: it stores what is new and reads the last blocks again once a minute. */
export function createEventReader(deps: {
  source: EventSource;
  store: EventStore;
  deployments: Deployment[];
  reportProblem: ReportProblemFn;
  /** Milliseconds since 1970. */
  now: () => number;
}): () => Promise<void> {
  const { source, store, deployments, reportProblem, now } = deps;
  const rereadAt = new Map<Deployment, number>();

  async function read(deployment: Deployment): Promise<void> {
    const startedAt = now();
    const latest = await source.getLatestBlock();
    reportProblem("rpc_behind", deployment.market, isBehind(latest.time));

    const cursor = store.loadCursor(deployment);
    const isRereadDue = startedAt - (rereadAt.get(deployment) ?? -Infinity) >= REREAD_EVERY_MS;
    const next = cursor ? cursor.blockNumber + 1 : deployment.deployBlock;
    let from = isRereadDue ? Math.max(next - BLOCKS_PER_PART, deployment.deployBlock) : next;

    while (from <= latest.number) {
      if (now() - startedAt >= LAST_PART_STARTS_MS) return;
      const range = { from, to: Math.min(from + BLOCKS_PER_PART - 1, latest.number) };
      const events = await source.getEvents(deployment, range);
      store.replaceEvents(deployment, range, events);
      // Already after the first part, which covers all of the old blocks. Otherwise a slow node would get stuck there.
      if (isRereadDue) rereadAt.set(deployment, startedAt);
      from = range.to + 1;
    }
    store.saveCaughtUp(deployment, latest.time);
  }

  const isBehind = (time: number) => now() / 1_000 - time > BEHIND_AFTER_S;

  return async () => {
    const results = await Promise.allSettled(
      deployments.map(async (deployment) => {
        try {
          await read(deployment);
        } finally {
          const caughtUpTo = store.loadCursor(deployment)?.caughtUpTo ?? 0;
          reportProblem("events_behind", deployment.market, isBehind(caughtUpTo));
        }
      }),
    );
    const errors = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason] : [],
    );
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, "Several markets could not be read");
  };
}
