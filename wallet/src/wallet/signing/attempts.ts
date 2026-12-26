import { refuse, type Result } from "#/contracts/public";
import type { BoundCaller, Clock, NativeHost } from "#/contracts/service";
import { createRequestId } from "./request";

/** Who has to be stopped: one profile, one connection, or everybody, for example when the computer is locked. */
export type Affected = { profileId: string } | { connectionId: string } | "all";

/** One question to the owner, from the window to the signature. */
export type Attempt = {
  requestId: string;
  /** For calls that can stop by themselves. */
  signal: AbortSignal;
  /** The answer, or the reason why nobody waits for it any more. A late answer is dropped. */
  wait: <Value>(call: () => Promise<Result<Value>>) => Promise<Result<Value>>;
};

export type StartTimeout = (milliseconds: number) => AbortSignal;

/** Every way out that is not a signature voids the decision on the native side, also an exception. */
export function createAttempts({
  host,
  clock,
  startTimeout,
}: {
  host: Pick<NativeHost, "withdrawApprovals">;
  clock: Clock;
  startTimeout: StartTimeout;
}) {
  const live = new Map<string, { caller: BoundCaller; stop: () => void }>();

  async function run<Value>(
    { caller, deadline, signal }: { caller: BoundCaller; deadline: bigint; signal: AbortSignal },
    work: (attempt: Attempt) => Promise<Result<Value>>,
  ): Promise<Result<Value>> {
    if (signal.aborted) return refuse("cancelled");
    const secondsLeft = deadline - clock.now();
    if (secondsLeft <= 0n) return refuse("consent_expired");

    const requestId = createRequestId();
    const stopped = new AbortController();
    const expired = startTimeout(Number(secondsLeft) * 1000);
    const ended = AbortSignal.any([signal, stopped.signal, expired]);
    const refuseEnded = () =>
      refuse(signal.aborted || stopped.signal.aborted ? "cancelled" : "consent_expired");
    const wait: Attempt["wait"] = async (call) => {
      if (ended.aborted) return refuseEnded();
      let onEnd = () => {};
      const end = new Promise<Result<never>>((resolve) => {
        onEnd = () => resolve(refuseEnded());
        ended.addEventListener("abort", onEnd, { once: true });
      });
      try {
        // A dependency must not throw. If one does, its text stays here.
        const answer = await Promise.race([call().catch(() => refuse("internal")), end]);
        return ended.aborted ? refuseEnded() : answer;
      } finally {
        ended.removeEventListener("abort", onEnd);
      }
    };

    live.set(requestId, { caller, stop: () => stopped.abort() });
    let isSigned = false;
    try {
      const result = await work({ requestId, signal: ended, wait });
      isSigned = result.ok;
      return result;
    } finally {
      live.delete(requestId);
      // Not awaited: the answer is already known, and the host drops the request at its deadline in any case.
      if (!isSigned) void host.withdrawApprovals({ scope: "request", requestId }).catch(() => {});
    }
  }

  const stop = (affected: Affected) => {
    for (const { caller, stop: stopOne } of live.values())
      if (isAffected(caller, affected)) stopOne();
  };
  return { run, stop };
}

function isAffected(caller: BoundCaller, affected: Affected): boolean {
  if (affected === "all") return true;
  return "profileId" in affected
    ? caller.profile.profileId === affected.profileId
    : caller.connectionId === affected.connectionId;
}
