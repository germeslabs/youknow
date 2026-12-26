import { belongsToEntry } from "@youknow/shared";
import type { Forecast, Forecasts } from "../ports/forecasts";
import type { ClosedEntry } from "./create-entry-look";

/**
 * Finds what the server can reveal for an entry, or says why there is nothing. The seller still can reveal it. Must be
 * asked only after the settlement. Throws when the stored row is broken.
 */
export function matchForecast(
  forecasts: Forecasts,
  { deployment, entry, round }: ClosedEntry,
): { forecast: Forecast } | { reason: string } {
  const forecast = forecasts.find(deployment, entry.commitHash);
  // The contract accepts a copied hash. Looking at the hash alone would publish somebody else's forecast.
  if (!forecast || !belongsToEntry(forecast, entry)) return { reason: "no matching forecast" };
  if (forecast.probs.length !== round.assets.length) return { reason: "a wrong number of assets" };
  return { forecast };
}
