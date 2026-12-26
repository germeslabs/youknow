import type { ComponentProps } from "react";
import type { RoundCountdown } from "./round-countdown";

/** An invented round from 10:00 to 10:10 for the UI kit and the tests, seen at 10:03:30. */
export const roundCountdownExample = {
	phase: "running",
	seconds: 390,
	extra: "0.00",
} satisfies ComponentProps<typeof RoundCountdown>;
