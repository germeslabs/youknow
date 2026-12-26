// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RoundPayoutHistory } from "./round-payout-history";
import { roundPayoutExample } from "./round-payout-history.example";

afterEach(cleanup);

it("shows the chosen round without a market around it", () => {
	const onValueChange = vi.fn();
	const { container } = render(
		<RoundPayoutHistory
			{...roundPayoutExample}
			onValueChange={onValueChange}
		/>,
	);
	expect(container.textContent).toContain(
		"Round that ended at 10:10. 2 of 3 forecasts paid extra. These paid the most:",
	);
	const links = screen.getAllByRole("link");
	expect(links).toHaveLength(1);
	expect(links[0]?.getAttribute("href")).toBe("#example-forecast");
	expect(links[0]?.textContent).toContain("0.15 back of 0.10");
	fireEvent.click(
		screen.getByRole("button", { name: /^Round that ended at 10:00/ }),
	);
	expect(onValueChange).toHaveBeenCalledWith("example-1");
});

it("promises no list when nothing paid extra", () => {
	const { container } = render(
		<RoundPayoutHistory
			{...roundPayoutExample}
			paidExtra={0}
			highlights={[]}
			onValueChange={() => {}}
		/>,
	);
	expect(container.textContent).toContain("0 of 3 forecasts paid extra.");
	expect(container.textContent).not.toContain("These paid the most");
	expect(screen.queryByRole("link")).toBeNull();
});
