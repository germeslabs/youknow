import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { createClaimReader } from "#/features/rounds/adapters/claim-reader";
import { createSqliteForecasts } from "#/features/rounds/adapters/sqlite-forecasts";
import { createSqliteRoundRequests } from "#/features/rounds/adapters/sqlite-round-requests";
import { createSettlementFee } from "#/features/rounds/adapters/viem-settlement-fee";
import { createSettlementTrial } from "#/features/rounds/adapters/viem-settlement-trial";
import { createClaims } from "#/features/rounds/usecases/create-claims";
import { createMarks } from "#/features/rounds/usecases/create-marks";
import { createOrganizerActions } from "#/features/rounds/usecases/create-organizer-actions";
import { createVoidCheck } from "#/features/rounds/usecases/create-void-check";
import { createEntryLook } from "#/features/rounds/usecases/create-entry-look";
import { createRevealWatch } from "#/features/rounds/usecases/create-reveal-watch";
import { createReveals } from "#/features/rounds/usecases/create-reveals";
import type { ChainClient } from "#/platform/chain/client";
import { findMarketMistakes } from "#/platform/chain/check-market";
import { createRoundReader } from "#/platform/chain/read-rounds";
import type { Logger } from "#/platform/logging/logger";
import { createProblemLog } from "#/platform/logging/problem-log";
import type { createPrices } from "./prices";
import type { SenderSettings } from "./sender-step";

/** What the two wallets do for rounds. Each function is a list of possible actions for one queue. */
export function createRounds(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  deployments: Deployment[];
  /** Every market in `shared/`, see `createLoops`. */
  configured: Deployment[];
  sending: SenderSettings;
  series: { lastStart: bigint } | undefined;
  prices: ReturnType<typeof createPrices>;
}) {
  const { db, client, logger, deployments, configured, sending, series, prices } = deps;
  const reader = createRoundReader(client);
  const onError = (error: unknown, subject: string) =>
    logger.error({ err: error, subject }, "could not prepare the work on rounds");

  const settlementFee = createSettlementFee(client);
  const organizer = createOrganizerActions({
    reader,
    loadPrices: prices.load,
    settlementFee,
    voidCheck: createVoidCheck({
      loadPrices: prices.load,
      findEvidence: prices.findEvidence,
      settlementFee,
      trial: createSettlementTrial(client, sending.accounts.organizer.address),
      savePrices: prices.save,
      reportProblem: createProblemLog(logger),
      now: Date.now,
    }),
    requests: createSqliteRoundRequests(db),
    findMistakes: (deployment) =>
      findMarketMistakes(client, deployment, {
        organizer: sending.accounts.organizer.address,
        relayer: sending.accounts.relayer.address,
      }),
    deployments: configured,
    watched: deployments,
    current: sending.market,
    ...(series ? { series } : {}),
    reportProblem: createProblemLog(logger),
    onError,
    now: Date.now,
  });
  const forecasts = createSqliteForecasts(db);
  // The relayer reads the entries once for reveals and claims.
  const entries = createEntryLook({ reader, deployments, onError, now: Date.now });
  const reveals = createReveals({
    entries,
    forecasts,
    onSkipped: (subject, reason) => logger.warn({ subject, reason }, "cannot reveal a forecast"),
    onError,
  });
  const claims = createClaims({
    entries,
    reader: createClaimReader(client, db),
    reportProblem: createProblemLog(logger),
    onError,
  });
  const watchReveals = createRevealWatch({
    reader,
    deployments,
    forecasts,
    reportProblem: createProblemLog(logger),
    onError,
    now: Date.now,
  });
  // Not the look of the relayer: the two loops run at the same time and pause at different moments.
  const marks = createMarks({
    entries: createEntryLook({ reader, deployments, onError, now: Date.now }),
  });
  return {
    organizer,
    marks,
    urgentReveals: reveals.urgent,
    reveals: reveals.all,
    claims,
    watchReveals,
  };
}
