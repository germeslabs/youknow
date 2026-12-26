import type { Deployment, Envelope } from "@youknow/shared";

type Hex = `0x${string}`;

export type Forecast = Omit<Envelope, "chainId" | "market">;

/** Forecasts that sellers gave to the site. Secret until they are revealed: never put one into a log or an error. */
export type Forecasts = {
  find: (deployment: Deployment, commitHash: Hex) => Forecast | undefined;
};
