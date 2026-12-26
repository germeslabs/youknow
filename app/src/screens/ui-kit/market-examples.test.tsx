// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RoundCountdown } from "#/features/market";
import { MarketExamples } from "./market-examples";

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	// jsdom has no canvas. The drawings are decorative.
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const market = () => within(screen.getByRole("tabpanel"));
const rows = (name: string) =>
	within(market().getByRole("list", { name })).getAllByRole("listitem");
const status = () => market().getByText(/^\d+( of \d+)? forecasts$/);
function press(name: string | RegExp) {
	fireEvent.click(market().getByRole("button", { name }));
}
function openTab(name: string) {
	fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
}
function choose(situation: string) {
	const select = screen.getByLabelText("Try a situation");
	const option = within(select).getByRole<HTMLOptionElement>("option", {
		name: situation,
	});
	fireEvent.change(select, { target: { value: option.value } });
}
function search(query: string) {
	fireEvent.change(market().getByRole("searchbox"), {
		target: { value: query },
	});
}

it("shows prices and coins, and no statistics, until results are counted", () => {
	render(<MarketExamples />);
	expect(
		screen.getByRole("heading", { name: "Will ETH and SOL go up?" }),
	).toBeTruthy();
	for (const row of rows("Forecasts on sale")) {
		expect(row.textContent).toContain("ETH and SOL");
		expect(row.textContent).not.toMatch(/right|calls|New/);
	}
	press("Filters");
	const panel = within(screen.getByRole("dialog", { name: "Filters" }));
	expect(
		panel
			.getAllByRole("radio")
			.map((radio) => radio.parentElement?.textContent),
	).toEqual([
		"Cheapest",
		"Selling out",
		"Any",
		"Up to 1",
		"Up to 2",
		"Up to 5",
	]);
	expect(panel.queryByRole("checkbox")).toBeNull();
	fireEvent.click(panel.getByRole("button", { name: "Show 24 of 24" }));

	fireEvent.click(
		screen.getByRole("checkbox", { name: "Results of sellers are counted" }),
	);
	press("Show 16 more");
	const all = rows("Forecasts on sale");
	const known = all.filter((row) => /% right/.test(row.textContent ?? ""));
	expect(known.length).toBeGreaterThan(0);
	// A share never stands without the number of rounds.
	for (const row of known) expect(row.textContent).toMatch(/\d+ rounds/);
	expect(market().getAllByText("New")).toHaveLength(2);
	expect(market().getAllByText("Test wallet")).toHaveLength(1);
});

it("removes filters one by one, keeps the focus and clears an empty search", () => {
	render(<MarketExamples />);
	press("Filters");
	fireEvent.click(screen.getByRole("radio", { name: "Up to 1" }));
	fireEvent.click(screen.getByRole("button", { name: /^Show \d+ of 24$/ }));
	search("eth");
	const both = status().textContent;
	press("Remove filter: Up to 1 USDC");
	expect(status().textContent).not.toBe(both);
	expect(document.activeElement).toBe(status());
	expect(
		market().getByRole("button", { name: "Remove filter: “eth”" }),
	).toBeTruthy();

	search("doge");
	expect(market().getByRole("heading", { name: "Nothing found" })).toBeTruthy();
	press("Clear search and filters");
	expect(status().textContent).toBe("24 forecasts");
	expect(document.activeElement).toBe(status());
	expect(rows("Forecasts on sale")).toHaveLength(8);
});

it("loads more rows and goes on from the first new one", () => {
	render(<MarketExamples />);
	press("Show 16 more");
	const all = rows("Forecasts on sale");
	expect(all).toHaveLength(24);
	expect(all[8]?.contains(document.activeElement)).toBe(true);
	expect(market().queryByRole("button", { name: /more$/ })).toBeNull();
	// Another search starts from its first rows again.
	search("eth");
	expect(rows("Forecasts on sale")).toHaveLength(8);
});

it("names every coin of the chosen round and stops at the latest one", () => {
	render(<MarketExamples />);
	openTab("Finished");
	const strip = within(market().getByRole("group", { name: "Finished hours" }));
	const hours = strip.getAllByRole("button");
	expect(hours).toHaveLength(12);
	const latest = strip.getByRole("button", { name: /Latest/, pressed: true });
	fireEvent.keyDown(latest, { key: "ArrowRight" });
	expect(latest.getAttribute("aria-pressed")).toBe("true");
	fireEvent.keyDown(latest, { key: "ArrowLeft" });
	expect(document.activeElement).toBe(hours[10]);
	expect(hours[10]?.getAttribute("aria-pressed")).toBe("true");
	for (const row of rows("Results of the round"))
		expect(row.textContent).toContain("BTC and ETH");
	fireEvent.keyDown(strip.getByRole("button", { pressed: true }), {
		key: "Home",
	});
	expect(document.activeElement).toBe(hours[0]);
	fireEvent.keyDown(strip.getByRole("button", { pressed: true }), {
		key: "End",
	});
	expect(document.activeElement).toBe(latest);
	press(/^Round 9 /);
	expect(
		market().getByText("Cancelled, no price for ETH and SOL"),
	).toBeTruthy();
	for (const row of rows("Results of the round"))
		expect(row.textContent).toContain("0.00 USDC");
});

it("does not sell from old data and offers to check again", () => {
	render(<MarketExamples />);
	const offers = () =>
		market().queryAllByRole("link", { name: /^See the forecast for/ });
	expect(offers().length).toBeGreaterThan(0);
	choose("Old data");
	const notice = market().getByText("You see old data");
	expect(notice.closest("[role=status]")).toBeTruthy();
	expect(offers()).toHaveLength(0);
	expect(market().getAllByText("Can’t buy now").length).toBeGreaterThan(0);
	press("Check again");
	expect(offers().length).toBeGreaterThan(0);
});

it("stops selling at the moment when sales close", () => {
	render(<MarketExamples />);
	act(() => vi.advanceTimersByTime(12 * 60_000 + 1000));
	expect(market().getAllByText("Sales closed").length).toBeGreaterThan(0);
	expect(
		market().queryAllByRole("link", { name: /^See the forecast for/ }),
	).toHaveLength(0);
	expect(
		screen.getByText(/14:00 to 14:55[.] Sales are closed[.]/),
	).toBeTruthy();
});

it("tells apart no round, no sellers, loading and no answer", () => {
	render(<MarketExamples />);
	const headings = {
		"No round on sale": "No round is on sale",
		"Nobody sells yet": "Nobody sells in this round yet",
		Loading: "Loading the market",
		"The market does not answer": "We can’t check it now",
	};
	for (const [situation, name] of Object.entries(headings)) {
		choose(situation);
		expect(market().getByRole("heading", { name })).toBeTruthy();
	}
	press("Try again");
	expect(rows("Forecasts on sale")).toHaveLength(8);
});

function Around({ onRender, until }: { onRender: () => void; until: number }) {
	onRender();
	return <RoundCountdown until={until} />;
}
it("counts down without rendering the page around it or speaking", () => {
	const onRender = vi.fn();
	const until = Math.floor(Date.now() / 1000) + 65;
	render(<Around onRender={onRender} until={until} />);
	const time = screen.getByText("01:05");
	act(() => vi.advanceTimersByTime(5000));
	expect(time.textContent).toBe("01:00");
	expect(onRender).toHaveBeenCalledTimes(1);
	expect(time.closest("[aria-live], [role=status], [role=timer]")).toBeNull();
	act(() => vi.advanceTimersByTime(120_000));
	expect(time.textContent).toBe("00:00");
});

it("shows a seller without a past as complete", () => {
	render(<MarketExamples />);
	fireEvent.click(screen.getByRole("radio", { name: "Not counted" }));
	expect(screen.queryByText("Calls right")).toBeNull();
	expect(screen.queryByRole("heading", { name: "Every hour" })).toBeNull();
	expect(
		screen.getByRole("link", { name: /^See the forecast, \d+[.]00 USDC$/ }),
	).toBeTruthy();
	fireEvent.click(screen.getByRole("radio", { name: "First forecast" }));
	expect(screen.getByText(/^No finished forecasts yet/)).toBeTruthy();
	expect(screen.queryByText("Average score")).toBeNull();
});

it("shows per-coin answers and keeps cancelled hours out of the buyer chart", () => {
	render(<MarketExamples />);
	expect(
		screen.getByRole("heading", { name: "How good is Meridian?" }),
	).toBeTruthy();
	expect(
		screen.getByRole("heading", { name: "Is Meridian right when it is sure?" }),
	).toBeTruthy();
	for (const label of ["Up to 64% sure", "65 to 74% sure", "75% and more"])
		expect(screen.getByText(label)).toBeTruthy();
	const chart = screen.getByRole("img", { name: /01:00: .*USDC/ });
	expect(chart.getAttribute("aria-label")).not.toContain("09:00");
	const hours = within(
		screen.getByRole("list", { name: "Results of the seller" }),
	);
	expect(hours.getAllByRole("listitem")).toHaveLength(12);
	expect(hours.getByText("Cancelled, no price")).toBeTruthy();
	expect(
		hours.getByRole("link", { name: /Round 11.*BTC [↑↓] .*ETH [↑↓]/ }),
	).toBeTruthy();
	expect(
		screen.getByRole("heading", { name: "Others for 14:00 to 14:55" }),
	).toBeTruthy();
	// By price, then by copies left.
	const names = ["Plumb", "Lantern", "Slowhand"].map((name) =>
		screen.getByText(name),
	);
	for (const [index, name] of names.slice(1).entries())
		expect(names[index]?.compareDocumentPosition(name)).toBe(
			Node.DOCUMENT_POSITION_FOLLOWING,
		);
});

it("connects an agent to sell from the market and from the page of a seller", () => {
	render(<MarketExamples />);
	press(/Let it sell its own forecast/);
	const dialog = within(screen.getByRole("dialog"));
	expect(dialog.getByText("3 of 3")).toBeTruthy();
	expect(dialog.getByRole("radio", { name: "Sell a forecast" })).toHaveProperty(
		"checked",
		true,
	);
	fireEvent.click(dialog.getByRole("button", { name: "Close" }));
	fireEvent.click(screen.getByRole("button", { name: "Connect an agent" }));
	expect(within(screen.getByRole("dialog")).getByText("1 of 3")).toBeTruthy();
});
