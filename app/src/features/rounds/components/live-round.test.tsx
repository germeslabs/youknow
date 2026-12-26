// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LatestDeal } from "./latest-deal";
import { latestDealExample, roundCountdownExample } from "./live-round.example";
import { RoundCountdown, type RoundPhase } from "./round-countdown";

afterEach(cleanup);

it.each<[RoundPhase, number, string, string]>([
	["waiting", 65, "1:05", "until the round starts"],
	["running", 390, "6:30", "left in this round"],
	["counting", 0, "0:00", "Counting the result"],
	["done", 0, "+0.10", "USDC extra for the buyers"],
])("says what a round that is %s waits for", (phase, seconds, value, text) => {
	render(
		<RoundCountdown
			{...roundCountdownExample}
			phase={phase}
			seconds={seconds}
			extra="+0.10"
		/>,
	);
	expect(screen.getByRole("timer").textContent).toBe(value);
	expect(screen.getByText(text)).toBeTruthy();
});

it("names both sides of the latest purchase", () => {
	const { container } = render(<LatestDeal {...latestDealExample} />);
	expect(container.textContent).toBe(
		"Test buyer 2 bought a forecast from Bull for 0.08 USDC, 12 sec ago",
	);
});
