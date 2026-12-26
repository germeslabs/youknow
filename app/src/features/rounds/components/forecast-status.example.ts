import type { ComponentProps } from "react";
import type { ForecastCalls } from "./forecast-calls";
import type { ForecastStatusProps } from "./forecast-status";

/**
 * An invented forecast for 0.08 USDC in a round from 10:00 to 10:10, for the UI kit and the tests. Its score is −0.25:
 * the seller paid 0.02 a copy.
 */
export const forecastStatusExamples = [
	{ kind: "sale", opensAt: "10:00" },
	{ kind: "shut", opensAt: "10:00" },
	{ kind: "running", publicAt: "10:10" },
	{ kind: "counting" },
	{ kind: "cancelled" },
	{ kind: "unopened" },
	{ kind: "earned", amount: "0.02" },
	{ kind: "paid", amount: "0.02" },
] satisfies ForecastStatusProps[];

export const forecastCallsExample = {
	calls: [
		{ symbol: "BTC", chance: 70, isRight: false },
		{ symbol: "ETH", chance: 35, isRight: true },
		{ symbol: "SOL", chance: 50, isRight: null },
	],
	verdict: "Right about 1 of 2 coins",
} satisfies ComponentProps<typeof ForecastCalls>;
