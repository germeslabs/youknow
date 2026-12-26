import type { ComponentProps } from "react";
import type { LatestDeal } from "./latest-deal";
import type { RoundCountdown } from "./round-countdown";

/** An invented round from 10:00 to 10:10 for the UI kit and the tests, seen at 10:03:30. */
export const roundCountdownExample = {
	phase: "running",
	seconds: 390,
	extra: "0.00",
} satisfies ComponentProps<typeof RoundCountdown>;

export const latestDealExample = {
	buyer: "Test buyer 2",
	seller: "Bull",
	price: "0.08",
	when: "12 sec ago",
} satisfies ComponentProps<typeof LatestDeal>;
