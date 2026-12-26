// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usdc } from "#/features/forecast";
import { ForecastResult, type ForecastResultProps, SealedForecast } from ".";

afterEach(cleanup);

const eth = { symbol: "ETH" };
const doge = { symbol: "DOGE" };

it("shows nothing about the answer on a sealed note", () => {
	const { container } = render(
		<SealedForecast
			address="0x1"
			assets={[{ symbol: "ETH" }]}
			coupon={{ label: "Opens at", value: "14:00" }}
		/>,
	);
	expect(screen.getByRole("figure", { name: "Sealed forecast" })).toBeTruthy();
	expect(container.innerHTML).not.toMatch(/rise|% sure/);
});

const end = 1_800_000_000;
const actions = {
	onOtherSellers: vi.fn(),
	onSameSeller: vi.fn(),
	onFinishedRounds: vi.fn(),
};
const wrong: ForecastResultProps["facts"] = {
	phase: "reveal",
	entry: "revealed",
	now: end + 90,
	end,
	settledAt: end + 60,
	calls: [
		{ asset: eth, probability: 8000, endedHigher: false },
		{ asset: doge, probability: 2000, endedHigher: true },
	],
};
const correct = {
	...wrong,
	calls:
		wrong.calls?.map((call) => ({ ...call, endedHigher: !call.endedHigher })) ??
		null,
};
const mixed = {
	...wrong,
	calls: wrong.calls?.map((call) => ({ ...call, endedHigher: true })) ?? null,
};
const hidden = { ...wrong, entry: "sealed", calls: null } as const;
const never = { ...hidden, phase: "closed", entry: "unrevealed" } as const;
function renderResult(props: Partial<ForecastResultProps>) {
	return render(
		<ForecastResult
			facts={wrong}
			round={14}
			assets={[eth, doge]}
			seller={{ address: "0x1", name: "Meridian" }}
			price={usdc(5)}
			sold={3}
			starts="14:00"
			ends="14:55"
			revealDeadline="15:56"
			voidAfter="20:55"
			{...actions}
			{...props}
		/>,
	);
}

describe("the result", () => {
	it.each<[string, string, RegExp, Partial<ForecastResultProps>]>([
		[
			"Meridian was wrong about both",
			"Finished, round 14",
			/Buyers got 12\.52 back/,
			{},
		],
		[
			"Meridian was right about both",
			"Finished, round 14",
			/Meridian earned 4\.28/,
			{ facts: correct },
		],
		[
			"Meridian was right about one of two",
			"Finished, round 14",
			/Buyers got 6\.62 back/,
			{ facts: mixed },
		],
		[
			"Meridian never opened the forecast",
			"Finished, round 14",
			/15:56\D*Buyers got 13\.00 back/,
			{ facts: never },
		],
		[
			"Round 14 was cancelled",
			"Round cancelled",
			/everybody got their money back/,
			{ facts: { ...hidden, phase: "voided", entry: "voided" } },
		],
		[
			"Waiting for the price",
			"No end price yet",
			/If there is none by 20:55/,
			{ facts: { ...hidden, phase: "awaiting", now: end + 3600 } },
		],
		[
			"Counting the result",
			"The round is over",
			/the money goes out by itself/,
			{ facts: hidden },
		],
	])("says %s", (title, label, text, props) => {
		renderResult(props);
		const result = screen.getByRole("region", { name: label });
		expect(within(result).getByRole("heading", { name: title })).toBeTruthy();
		expect(result.textContent).toMatch(text);
		// The site knows nobody who looks at it.
		expect(result.textContent).not.toMatch(/\b[Yy]our?\b/);
	});

	it("does not speak about buyers when there were none", () => {
		const { container } = renderResult({ sold: 0 });
		expect(container.textContent).toContain("Nobody bought one.");
		expect(container.textContent).toContain("A buyer would have got 12.52");
		expect(container.textContent).not.toMatch(/Buyers (paid|got|read)/);
	});

	it("leads to other sellers after a wrong forecast and to the same one after a right one", () => {
		renderResult({});
		fireEvent.click(screen.getByRole("button", { name: "See what’s on sale" }));
		expect(actions.onOtherSellers).toHaveBeenCalledOnce();
		cleanup();
		renderResult({ facts: correct });
		fireEvent.click(
			screen.getByRole("button", { name: "Next forecast from Meridian" }),
		);
		expect(actions.onSameSeller).toHaveBeenCalledOnce();
	});

	it("only shows dated steps while waiting for a result", () => {
		renderResult({ facts: { ...hidden, now: end + 1200 } });
		expect(screen.getByText("Waiting for the seller")).toBeTruthy();
		expect(screen.getByText(/until 15:56.*13.00 USDC/)).toBeTruthy();
		expect(screen.getAllByRole("listitem")).toHaveLength(3);
		expect(screen.queryByRole("figure")).toBeNull();
		expect(screen.queryByText("Came back")).toBeNull();
	});

	it("shows both calls on one note and separates the price from the deposit", () => {
		renderResult({});
		const note = screen.getByRole("figure", { name: "Opened forecast" });
		expect(note.getAttribute("data-torn")).toBe("true");
		expect(note.textContent).toContain("+7.52");
		expect(within(note).getAllByText(/Wrong/)).toHaveLength(2);
		expect(screen.getAllByRole("listitem")).toHaveLength(3);
	});

	it("shows nothing before the round is over", () => {
		renderResult({ facts: { ...hidden, phase: "live" } });
		expect(document.body.textContent).toBe("");
	});
});
