// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ForecastCalls } from "./forecast-calls";
import { ForecastStatus } from "./forecast-status";
import {
	forecastCallsExample,
	forecastStatusExamples,
} from "./forecast-status.example";

afterEach(cleanup);

it("has words of its own for every state", () => {
	const texts = forecastStatusExamples.map((example) => {
		const { container, unmount } = render(<ForecastStatus {...example} />);
		const text = container.textContent;
		unmount();
		return text;
	});
	expect(texts).toEqual([
		"SealedBuyers read it at 10:00",
		"SealedOpens for buyers at 10:00",
		"SealedPublic after 10:10",
		"Time is upCounting the result",
		"CancelledThe buyers got their money back",
		"Never openedSo the buyers were paid",
		"The seller earned0.02 USDC a copy",
		"The seller paid0.02 USDC per copy",
	]);
});

it("shows the side of every call, how sure it was and whether it was right", () => {
	render(<ForecastCalls {...forecastCallsExample} />);
	expect(
		screen.getAllByRole("listitem").map(({ textContent }) => textContent),
	).toEqual([
		"BTC ↑70% sure✕ wrong",
		"ETH ↓65% sure✓ right",
		"SOL 50% sureNo side",
	]);
	expect(screen.getByText("Right about 1 of 2 coins")).toBeTruthy();
});
