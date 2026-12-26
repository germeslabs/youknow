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
import {
	ForecastMaker,
	ForecastResult,
	type ForecastResultProps,
	SealedForecast,
} from ".";

afterEach(cleanup);

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const eth = { symbol: "ETH" };
const doge = { symbol: "DOGE" };

function renderMaker(props: Partial<Parameters<typeof ForecastMaker>[0]> = {}) {
	const actions = { onSeal: vi.fn(), onGetUsdc: vi.fn(), onMarket: vi.fn() };
	const all = {
		assets: [eth, doge],
		starts: "14:00",
		ends: "14:55",
		address: "0x1",
		balance: usdc(20),
		...actions,
		...props,
	};
	const view = render(<ForecastMaker {...all} />);
	return {
		...actions,
		update: (next: typeof props) =>
			view.rerender(<ForecastMaker {...all} {...next} />),
	};
}
function answer(coin: string, name: string) {
	const card = within(screen.getByRole("region", { name: coin }));
	fireEvent.click(card.getByRole("button", { name }));
}
function setSure(coin: string, value: number) {
	fireEvent.change(
		screen.getByRole("slider", { name: `How sure are you? ${coin}` }),
		{ target: { value } },
	);
}

describe("making a forecast", () => {
	it("goes from the answers to the signature and sends probabilities of a higher price", () => {
		const { onSeal } = renderMaker();
		expect(button("Next: price")).toHaveProperty("disabled", true);
		answer("DOGE", "Won’t rise");
		setSure("DOGE", 58);
		const draft = within(screen.getByRole("figure", { name: "Your forecast" }));
		expect(draft.getByText("58%")).toBeTruthy();
		expect(draft.getByText("No answer yet")).toBeTruthy();
		expect(draft.getByText("Won’t rise")).toBeTruthy();
		click("Next: price");
		expect(document.activeElement).toBe(
			screen.getByRole("heading", { name: "Set your price" }),
		);
		expect(screen.getByText("4.80 USDC")).toBeTruthy();
		click("Next: check");
		expect(
			within(screen.getByRole("figure", { name: "Opened forecast" })).getByText(
				"Won’t rise",
			),
		).toBeTruthy();
		expect(screen.getByText(/You skip ETH.*about half/)).toBeTruthy();
		click("Seal and put in 4.80 USDC");
		expect(onSeal).toHaveBeenCalledExactlyOnceWith({
			probabilities: [5000, 4200],
			price: usdc(1),
			copies: 3,
			deposit: 4_800_000n,
		});
	});

	it("removes an answer and keeps its level for a second thought", () => {
		renderMaker();
		answer("ETH", "Will rise");
		setSure("ETH", 72);
		click("Skip ETH");
		expect(screen.queryByRole("slider")).toBeNull();
		expect(document.activeElement).toBe(
			screen.getByRole("region", { name: "ETH" }),
		);
		expect(button("Next: price")).toHaveProperty("disabled", true);
		answer("ETH", "Won’t rise");
		expect(screen.getByRole("slider")).toHaveProperty("value", "72");
	});

	it("keeps everything else after a change from the last step", () => {
		renderMaker();
		answer("ETH", "Will rise");
		click("Next: price");
		fireEvent.change(screen.getByRole("textbox", { name: "Price, 1 to 100" }), {
			target: { value: "2" },
		});
		click("Copies: less");
		click("Next: check");
		click("Change your answer");
		answer("ETH", "Won’t rise");
		click("Next: price");
		click("Next: check");
		expect(
			within(screen.getByRole("figure", { name: "Opened forecast" })).getByText(
				"Won’t rise",
			),
		).toBeTruthy();
		expect(screen.getByText("2 copies, 2.00 USDC each")).toBeTruthy();
		expect(button("Seal and put in 6.40 USDC")).toBeTruthy();
	});

	it("switches the button off without enough money and says what to do", () => {
		const { onGetUsdc, onSeal, update } = renderMaker({ balance: null });
		answer("ETH", "Will rise");
		click("Next: price");
		click("Next: check");
		expect(button("Log in, seal and put in 4.80 USDC")).toBeTruthy();
		update({ balance: usdc(1) });
		expect(button("Seal and put in 4.80 USDC")).toHaveProperty(
			"disabled",
			true,
		);
		expect(screen.getByRole("status").textContent).toContain(
			"You have 1.00 USDC",
		);
		click("get test USDC");
		expect(onGetUsdc).toHaveBeenCalledExactlyOnceWith(4_800_000n);
		click("Change the price or copies");
		expect(button("Next: check")).toHaveProperty("disabled", true);
		expect(onSeal).not.toHaveBeenCalled();
	});

	it("offers no second forecast while one is on its way", () => {
		renderMaker({
			unavailable: {
				sending: {
					probabilities: [6400, 5000],
					price: usdc(2),
					copies: 5,
					deposit: usdc(16),
				},
			},
		});
		expect(screen.getByText("16.00 USDC")).toBeTruthy();
		expect(screen.getAllByRole("button")).toEqual([
			button("Back to the market"),
		]);
	});
});

it("shows the same sealed note for every forecast with this price", () => {
	const { container } = render(
		<SealedForecast
			address="0x1"
			label="Round 14"
			opens="Opens at 14:00"
			price={usdc(5)}
		/>,
	);
	expect(screen.getByRole("figure", { name: "Sealed forecast" })).toBeTruthy();
	expect(container.textContent).toContain("+7.52");
	expect(container.innerHTML).not.toMatch(/rise|% sure/);
});

const end = 1_800_000_000;
const actions = {
	onOtherSellers: vi.fn(),
	onSameSeller: vi.fn(),
	onMakeForecast: vi.fn(),
	onDeals: vi.fn(),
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
function renderResult(props: Partial<ForecastResultProps>) {
	render(
		<ForecastResult
			side="buyer"
			facts={wrong}
			round={14}
			assets={[eth, doge]}
			seller={{ address: "0x1" }}
			price={usdc(5)}
			sold={3}
			copies={5}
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
	it.each<[string, string, Partial<ForecastResultProps>]>([
		["You made 7.52 USDC", "The seller was wrong about both", {}],
		[
			"You paid 4.28 USDC for a good forecast",
			"The seller was right about both",
			{ facts: correct },
		],
		[
			"You earned 12.84 USDC",
			"Your forecast was right about both",
			{ side: "seller", facts: correct },
		],
		[
			"You made 1.62 USDC",
			"The seller was right about one of two",
			{ facts: mixed },
		],
		[
			"You lost 24.00 USDC",
			"Your forecast was never opened",
			{
				side: "seller",
				facts: { ...hidden, phase: "closed", entry: "unrevealed" },
			},
		],
		[
			"The seller was wrong about both",
			"Finished, round 14",
			{ side: "visitor" },
		],
		[
			"You lost 22.56 USDC",
			"Your forecast was wrong about both",
			{ side: "seller" },
		],
		[
			"You got the deposit back",
			"Nobody bought it",
			{ side: "seller", sold: 0 },
		],
		[
			"You made 8.00 USDC",
			"The seller never opened the forecast",
			{ facts: { ...hidden, phase: "closed", entry: "unrevealed" } },
		],
		[
			"You got all 5.00 USDC back",
			"Round cancelled",
			{ facts: { ...hidden, phase: "voided", entry: "voided" } },
		],
		[
			"Your 5.00 USDC is safe",
			"No end price yet",
			{ facts: { ...hidden, phase: "awaiting", now: end + 3600 } },
		],
		["Counting your result", "The round is over", { facts: hidden }],
	])("says %s", (title, label, props) => {
		renderResult(props);
		const banner = within(screen.getByRole("region", { name: label }));
		expect(banner.getByRole("heading", { name: title })).toBeTruthy();
	});

	it("says that the money is in the wallet only after the claim", () => {
		renderResult({ claim: { claimed: false, amount: null } });
		expect(
			screen.getByText("12.52 USDC is on its way to your wallet"),
		).toBeTruthy();
		cleanup();
		renderResult({
			claim: {
				claimed: true,
				amount: 12_520_000n,
				transactionUrl: "https://example.org/tx",
			},
		});
		expect(screen.getByText("12.52 USDC is in your wallet")).toBeTruthy();
		expect(screen.getByRole("link", { name: /See the payment/ })).toBeTruthy();
	});

	it("leads to other sellers after a wrong forecast", () => {
		renderResult({});
		click("See what’s on sale");
		expect(actions.onOtherSellers).toHaveBeenCalledOnce();
	});

	it("only shows dated steps while waiting for a result", () => {
		renderResult({
			facts: { ...hidden, now: end + 1200 },
			claim: { claimed: true, amount: usdc(5) },
		});
		expect(screen.getByText("Waiting for the seller")).toBeTruthy();
		expect(screen.getByText(/until 15:56.*13.00 USDC/)).toBeTruthy();
		expect(screen.getAllByRole("listitem")).toHaveLength(3);
		expect(screen.queryByRole("figure")).toBeNull();
		expect(screen.queryByText(/in your wallet/)).toBeNull();
	});
	it("shows both calls on one note and separates money paid from the deposit", () => {
		renderResult({});
		const note = screen.getByRole("figure", { name: "Opened forecast" });
		expect(note.getAttribute("data-torn")).toBe("true");
		expect(note.textContent).toContain("+7.52");
		expect(within(note).getAllByText(/Wrong/)).toHaveLength(2);
		expect(
			screen.getByText(/Will ETH and DOGE rise from 14:00 to 14:55/),
		).toBeTruthy();
		expect(screen.getAllByRole("listitem")).toHaveLength(3);
		click("My deals");
		expect(actions.onDeals).toHaveBeenCalledOnce();
	});
	it("shows nothing before the round is over", () => {
		renderResult({ facts: { ...hidden, phase: "live" } });
		expect(document.body.textContent).toBe("");
	});
});
