import { setTimeout as pause } from "node:timers/promises";
import {
  formatReference,
  ok,
  parseReference,
  type ProfileState,
  type Reference,
  refuse,
  type Result,
  type ToolOutput,
} from "#/contracts/public";
import type {
  BoundCaller,
  ChainReader,
  Challenge,
  CheckedOpening,
  MarketService,
  PolicyVerifier,
  ProfileKey,
  WalletService,
} from "#/contracts/service";
import { checkOpening, checkPurchase, verifyForecast } from "#/security/opening";
import { isSameProfile } from "#/security/profile";
import type { ReadyProfile, SigningCoordinator } from "#/wallet/signing";

type Opened = ToolOutput<"open_forecast">;

/** Below the limit of the local channel, 25 seconds, and of the agent clients, about a minute. The owner may need more. */
const ANSWER_WITHIN_MS = 15_000;
const ASK_AGAIN_SECONDS = 5;
/** Longer than a message of the market lives. Then an answer that nobody has fetched is forgotten. */
const KEEP_ANSWER_MS = 300_000;
/** Base makes a block every two seconds, and our node can be some blocks behind the one of the market. */
const NEWER_BLOCK_MS = 2_000;
const CHAIN_READS = 3;

type Job = {
  stop: () => void;
  /** Calls that wait for this work right now. */
  callers: number;
  /** Known once the chain has been read. */
  opensAt: number | undefined;
  done: Promise<Result<Opened>>;
};

type Deps = {
  market: Pick<MarketService, "challengeForecast" | "openForecast">;
  chain: Pick<ChainReader, "purchaseSnapshot">;
  policies: PolicyVerifier;
  coordinator: Pick<SigningCoordinator, "signOpening">;
  /** The same as for the coordinator. */
  currentProfile: (key: ProfileKey) => Result<ReadyProfile>;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<unknown>;
};

/**
 * `open_forecast` of the service. The owner may think for minutes and an agent cannot wait that long, so the work goes on
 * by itself: the agent gets `wait`, asks again, and the same work answers. There is one window for one entry and
 * connection. The result lives in memory, is given once, and only to the connection that the owner has seen.
 */
export function createOpenForecast({
  sleep = (milliseconds, signal) => pause(milliseconds, undefined, { signal }),
  ...deps
}: Deps): WalletService["open_forecast"] {
  const jobs = new Map<string, Job>();

  function start(key: string, caller: BoundCaller, entry: Reference): Job {
    const controller = new AbortController();
    const forget = () => {
      if (jobs.get(key) === job) jobs.delete(key);
    };
    const job: Job = {
      stop: () => {
        controller.abort();
        forget();
      },
      callers: 0,
      opensAt: undefined,
      done: Promise.resolve(refuse("internal")),
    };
    // The text of an unexpected error may hold anything, so it stays here.
    job.done = openOnce({ ...deps, sleep }, caller, entry, controller.signal, (opensAt) => {
      job.opensAt = opensAt;
    }).catch(() => refuse("internal"));
    void job.done.then(() => setTimeout(forget, KEEP_ANSWER_MS).unref());
    jobs.set(key, job);
    return job;
  }

  return async (caller, input, signal) => {
    if (signal.aborted) return refuse("cancelled");
    const entry = parseReference(input.entry);
    const { installationId, profileId, generation } = caller.profile;
    const key = [
      caller.connectionId,
      installationId,
      profileId,
      generation,
      formatReference(entry),
    ].join(" ");
    const job = jobs.get(key) ?? start(key, caller, entry);

    job.callers += 1;
    const waiting = new AbortController();
    const stopWaiting = AbortSignal.any([signal, waiting.signal]);
    const answer = await Promise.race([
      job.done,
      sleep(ANSWER_WITHIN_MS, stopWaiting).then(
        () => undefined,
        () => undefined,
      ),
    ]);
    waiting.abort();
    job.callers -= 1;
    if (signal.aborted) {
      // Another call of the same connection may still wait for this window.
      if (job.callers === 0) job.stop();
      return refuse("cancelled");
    }
    if (!answer) {
      const { opensAt } = job;
      if (opensAt === undefined) return refuse("chain_unavailable", ASK_AGAIN_SECONDS);
      const wait = { opensAt, retryAfterSeconds: ASK_AGAIN_SECONDS };
      return ok({ state: "wait", entry: formatReference(entry), ...wait });
    }
    if (jobs.get(key) === job) jobs.delete(key);
    if (!answer.ok || answer.value.state !== "open") return answer;
    // The owner can have disconnected the wallet after the consent, also while the answer was waiting here.
    const profile = readProfile(deps, caller);
    return profile.ok ? answer : profile;
  };
}

/** From the first look at the chain to the proven forecast. */
async function openOnce(
  { market, chain, policies, coordinator, ...deps }: Deps & Required<Pick<Deps, "sleep">>,
  caller: BoundCaller,
  entry: Reference,
  signal: AbortSignal,
  reportStart: (opensAt: number) => void,
): Promise<Result<Opened>> {
  const profile = readProfile(deps, caller);
  if (!profile.ok) return profile;
  const { key, address: buyer } = profile.value;
  const readChain = () => chain.purchaseSnapshot({ entry, buyer });

  const [policy, before] = await Promise.all([policies.resolve(key, buyer, signal), readChain()]);
  if (signal.aborted) return refuse("cancelled");
  if (!policy.ok) return policy;
  if (!before.ok) return before;
  const question = { entry, profile: profile.value, policy: policy.value };
  const purchase = checkPurchase({ ...question, chain: before.value });
  if (!purchase.ok) return purchase;
  // The market is not asked: there is nothing to sign yet.
  if (purchase.value.state === "wait") return ok(purchase.value);
  reportStart(Number(before.value.round.start));

  const challenge = await market.challengeForecast({ entry, buyer }, signal);
  if (!challenge.ok) return challenge;
  // Our node has seen the start of the round and the node of the market has not.
  if (challenge.value.state === "wait") return refuse("chain_unavailable", ASK_AGAIN_SECONDS);
  const opening = await checkChallenge(challenge.value.challenge);
  if (!opening.ok) return opening;

  const signature = await coordinator.signOpening({ caller, opening: opening.value }, signal);
  if (!signature.ok) return signature;
  if (signal.aborted) return refuse("cancelled");
  const { expiresAt } = opening.value;
  const answer = await market.openForecast(
    { entry, buyer, expiresAt, signature: signature.value },
    signal,
  );
  if (!answer.ok) return answer;

  // The owner has agreed already, so a node that fails for a moment must not cost another consent.
  for (let reads = 1; ; reads += 1) {
    const after = await readChain();
    if (signal.aborted) return refuse("cancelled");
    if (after.ok) return verifyForecast({ ...question, chain: after.value }, answer.value);
    if (after.error.code !== "chain_unavailable" || reads === CHAIN_READS) return after;
    await deps.sleep(NEWER_BLOCK_MS, signal).catch(() => {});
  }

  /** Reads the chain again while our block is older than the message. */
  async function checkChallenge(given: Challenge): Promise<Result<CheckedOpening>> {
    for (let reads = 1; ; reads += 1) {
      const snapshot = await readChain();
      if (signal.aborted) return refuse("cancelled");
      if (!snapshot.ok) return snapshot;
      const checked = checkOpening({ ...question, chain: snapshot.value }, given);
      if (checked.ok) {
        return checked.value.state === "sign"
          ? ok(checked.value.opening)
          : refuse("chain_unavailable", ASK_AGAIN_SECONDS);
      }
      const isOlder =
        checked.error.code === "market_unavailable" && given.expiresAt > snapshot.value.head.time;
      if (!isOlder || reads === CHAIN_READS) return checked;
      await deps.sleep(NEWER_BLOCK_MS, signal).catch(() => {});
    }
  }
}

function readProfile(
  { currentProfile }: Pick<Deps, "currentProfile">,
  { profile: wanted }: BoundCaller,
): Result<ReadyProfile> {
  const profile = currentProfile(wanted);
  if (!profile.ok) return profile;
  const { key, state } = profile.value;
  if (!isSameProfile(key, wanted)) return refuse("unbound");
  return state === "ready" ? profile : refuse(refusalOf[state]);
}

const refusalOf = {
  unconfigured: "wallet_not_configured",
  importing: "wallet_not_configured",
  choosing_address: "wallet_not_configured",
  verifying_policy: "policy_unverified",
  blocked: "isolation_unverified",
  disabled: "wallet_disabled",
  delete_pending: "wallet_disabled",
} as const satisfies Record<Exclude<ProfileState, "ready">, string>;
