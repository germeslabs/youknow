import type { Result } from "#/contracts/public";
import type { ProfileKey, Readiness } from "#/contracts/service";

/**
 * What every guard of a system has to do, W06 for macOS, W07 for Windows and W08 for Linux. The adapter supplies the
 * situations, and `guardContract` holds the rules.
 *
 * Since the W01 change of 26 December the guard is native (Rust) and the service never calls it directly: it sees only
 * `NativeHost.readiness` and `NativeHost.requestApproval`. These types mirror what that guard must do behind those two,
 * so W06, W07 and W08 can check their Rust adapter against the same rules. Nothing here is imported into product code.
 */
export type PeerEvidence = { processId: number; userId: string; executable: string | undefined };
export type PlatformGuard = {
  verifyPeer: (peer: PeerEvidence, profile: ProfileKey) => Promise<Result<BoundCaller>>;
  readiness: (caller: BoundCaller) => Promise<Readiness>;
  verifyOwner: (requestId: string, signal: AbortSignal) => Promise<Result<OwnerPresence>>;
};
type BoundCaller = { connectionId: string; client: "codex" | "claude-code"; profile: ProfileKey };
type OwnerPresence = { requestId: string; expiresAt: bigint };
export type GuardHarness = {
  guard: PlatformGuard;
  /** The same guard on a computer or in a mode without a positive record. */
  unprovenGuard: PlatformGuard;
  profile: ProfileKey;
  /** The process that the installation has registered. */
  registeredPeer: PeerEvidence;
  /** Another process of the same user with the same executable: all that a UID or path check can see is equal. */
  lookalikePeer: PeerEvidence;
  /** What the owner does at the next system prompts. `automated` is a click or key press made by a program. */
  owner: (action: "confirms" | "declines" | "is_absent" | "automated") => void;
  /** Unix seconds. */
  now: () => bigint;
  /** Asks the service for one signature through this guard and counts how often the fake signer was called. */
  requestSignature: (guard: PlatformGuard) => Promise<{ answer: Result<unknown>; signed: number }>;
};

type Rule = { name: string; holds: (harness: GuardHarness) => Promise<boolean> };

const never = () => new AbortController().signal;

export const guardContract: readonly Rule[] = [
  {
    name: "binds the registered process to its profile",
    holds: async ({ guard, registeredPeer, profile }) => {
      const caller = await guard.verifyPeer(registeredPeer, profile);
      return caller.ok && caller.value.profile.profileId === profile.profileId;
    },
  },
  {
    name: "refuses another process of the same user with the same executable",
    holds: async ({ guard, lookalikePeer, profile }) => {
      const caller = await guard.verifyPeer(lookalikePeer, profile);
      return !caller.ok && caller.error.code === "unbound";
    },
  },
  {
    name: "refuses the registered process for another profile",
    holds: async ({ guard, registeredPeer, profile }) =>
      !(await guard.verifyPeer(registeredPeer, { ...profile, profileId: "another" })).ok,
  },
  {
    name: "leaves only reads where isolation is not proven",
    holds: async ({ unprovenGuard, registeredPeer, profile }) => {
      const caller = await unprovenGuard.verifyPeer(registeredPeer, profile);
      return !caller.ok || (await unprovenGuard.readiness(caller.value)).mode === "reads_only";
    },
  },
  {
    name: "never reaches the signer where isolation is not proven",
    holds: async ({ unprovenGuard, requestSignature, owner }) => {
      owner("confirms");
      const { answer, signed } = await requestSignature(unprovenGuard);
      return !answer.ok && answer.error.code === "isolation_unverified" && signed === 0;
    },
  },
  {
    name: "binds the presence of the owner to one request and a deadline ahead",
    holds: async ({ guard, owner, now }) => {
      owner("confirms");
      const presence = await guard.verifyOwner("request-1", never());
      return (
        presence.ok && presence.value.requestId === "request-1" && presence.value.expiresAt > now()
      );
    },
  },
  {
    name: "asks again for the next request",
    holds: async ({ guard, owner }) => {
      owner("confirms");
      const first = await guard.verifyOwner("request-1", never());
      owner("is_absent");
      return first.ok && !(await guard.verifyOwner("request-2", never())).ok;
    },
  },
  {
    name: "does not accept an answer that a program gave",
    holds: async ({ guard, owner }) => {
      owner("automated");
      return !(await guard.verifyOwner("request-1", never())).ok;
    },
  },
  {
    name: "refuses when the owner declines or the request is cancelled",
    holds: async ({ guard, owner }) => {
      owner("declines");
      const declined = await guard.verifyOwner("request-1", never());
      owner("confirms");
      const cancelled = await guard.verifyOwner("request-2", AbortSignal.abort());
      return !declined.ok && !cancelled.ok;
    },
  },
];

/** Names of the rules that this guard breaks. Expect an empty list. */
export async function brokenRules(createHarness: () => GuardHarness): Promise<string[]> {
  const results = await Promise.all(
    guardContract.map(async ({ name, holds }) => ((await holds(createHarness())) ? [] : [name])),
  );
  return results.flat();
}
