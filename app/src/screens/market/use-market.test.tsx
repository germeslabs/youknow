// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	within,
} from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {
	MarketEntry,
	MarketPurchase,
	MarketRound,
	MarketSnapshot,
} from "#/features/rounds";
import { MarketScreen } from "./market-screen";
import { totalsOf } from "./model";
import { useMarket, usePrices } from "./use-market";

vi.mock("next/navigation", () => ({
	usePathname: () =>
		useSyncExternalStore(
			(update) => {
				window.addEventListener("popstate", update);
				return () => window.removeEventListener("popstate", update);
			},
			() => window.location.pathname,
		),
}));

const NOW = Date.UTC(2026, 11, 26, 10) / 1000;
/** The clock of the visitor is an hour fast. The page must count from the clock of the server. */
const CLOCK_ERROR = 3600;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;
const [market, seller, buyer] = [address(1), address(2), address(3)];

const purchase = (back: number | null): MarketPurchase => ({
	buyer,
	time: NOW - 90,
	back,
});

const roundOf = (
	id: number,
	start: number,
	entry: Partial<MarketEntry> | null,
	settled = false,
): MarketRound => ({
	chainId: 84532,
	market,
	roundId: `${id}`,
	kind: "demo",
	start,
	end: start + 600,
	isSettled: settled,
	isVoided: false,
	assets: [
		{
			symbol: "BTC",
			startPrice: settled ? 100 : null,
			endPrice: settled ? 101 : null,
			up: settled ? true : null,
		},
	],
	entries: entry
		? [
				{
					entryId: `${id}`,
					seller,
					price: 100_000,
					maxCopies: 5,
					envelopeReady: true,
					probs: null,
					score: null,
					purchases: [],
					...entry,
				},
			]
		: [],
});

/** Finished. The forecast was right, so nothing came back: that is zero and not null. */
const first = roundOf(
	1,
	NOW - 1200,
	{ probs: [8000], score: 1, purchases: [purchase(0)] },
	true,
);
/** Running, its forecast is not opened and the purchase waits for a result. */
const second = roundOf(2, NOW - 60, { purchases: [purchase(null)] });
const secondPaid = roundOf(2, NOW - 60, {
	probs: [2000],
	score: -0.5,
	purchases: [purchase(150_000)],
});
const third = roundOf(3, NOW + 540, null);

const initial: MarketSnapshot = {
	now: NOW,
	asOf: NOW - 10,
	isCut: true,
	rounds: [second, first],
	testWallets: { [seller]: "youknow test seller: bull" },
};

type Asked = { url: string; at: number; isAborted: boolean };
let asked: Asked[];
let server: {
	rounds: MarketRound[];
	asOf: number | null;
	/** How long an answer takes, in milliseconds. */
	delay: (url: string) => number;
	fail: (() => Response) | null;
};

const serverNow = () => Math.floor(Date.now() / 1000) - CLOCK_ERROR;

/** Answers like the two routes of the site. Like in a browser, a request that was given up never answers. */
function answer(url: string): Response {
	if (server.fail) return server.fail();
	if (url.endsWith("/prices"))
		return Response.json({ step: 10, seconds: 0, prices: {}, url });
	const endsAfter = Number(url.split("endsAfter=")[1]);
	return Response.json({
		now: serverNow(),
		asOf: server.asOf,
		isCut: true,
		testWallets: {},
		rounds: server.rounds.filter(({ end }) => end > endsAfter),
	} satisfies MarketSnapshot);
}

beforeEach(() => {
	vi.useFakeTimers({ now: (NOW + CLOCK_ERROR) * 1000 });
	asked = [];
	server = {
		rounds: [third, secondPaid, first],
		asOf: NOW - 10,
		delay: () => 0,
		fail: null,
	};
	vi.stubGlobal(
		"fetch",
		(url: string, { signal }: { signal: AbortSignal }) =>
			new Promise<Response>((resolve, reject) => {
				const one: Asked = { url, at: Date.now(), isAborted: false };
				asked.push(one);
				const reply = () => {
					try {
						resolve(answer(url));
					} catch (error) {
						reject(error);
					}
				};
				const delay = server.delay(url);
				if (delay === 0) return reply();
				const timer = setTimeout(reply, delay);
				signal.addEventListener("abort", () => {
					one.isAborted = true;
					clearTimeout(timer);
					reject(signal.reason);
				});
			}),
	);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	vi.spyOn(window, "scrollTo").mockReturnValue();
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	window.history.replaceState(null, "", "/");
});

const wait = (milliseconds = 0) =>
	act(() => vi.advanceTimersByTimeAsync(milliseconds));
const setHidden = (isHidden: boolean) => {
	vi.spyOn(document, "hidden", "get").mockReturnValue(isHidden);
	document.dispatchEvent(new Event("visibilitychange"));
};
const use = (snapshot = initial) =>
	renderHook(() => useMarket(snapshot)).result;
type Live = ReturnType<typeof use>;
const ids = ({ current }: Live) =>
	current.market.rounds.map(({ roundId }) => roundId);
/** The same purchases as each page counts them: Deals, Sellers and Buyers. */
const totals = ({ current }: Live) => {
	const { deals, accounts } = current.market;
	return [
		totalsOf(deals),
		totalsOf(accounts.get(seller)?.sold ?? []),
		totalsOf(accounts.get(buyer)?.bought ?? []),
	];
};

it("shows the market of the server before the first answer", () => {
	const live = use();
	expect(ids(live)).toEqual(["1", "2"]);
	expect(live.current).toMatchObject({ now: NOW, isLive: true });
	const [paid, open] = live.current.market.rounds;
	expect(paid?.deals[0]).toMatchObject({ back: 0, gain: -0.1 });
	expect(open?.deals[0]).toMatchObject({ back: null, gain: 0 });
	expect(open?.entries[0]).toMatchObject({ probs: null, score: null });
	expect(open?.assets[0]).toMatchObject({ startPrice: null, up: null });
	expect(live.current.market.closed).toHaveLength(1);
});

it("adds a new answer to the rounds it has, and the same answer again changes nothing", async () => {
	const live = use();
	await wait();
	expect(asked.map(({ url }) => url)).toEqual([
		`/api/market?endsAfter=${NOW - 10}`,
	]);
	expect(ids(live)).toEqual(["1", "2", "3"]);
	const once = totals(live);
	for (const total of once) {
		expect(total).toMatchObject({ deals: 2, extra: 1 });
		// 0.05 above the price in the second round, the price of 0.10 lost in the first one.
		expect(total.gain).toBeCloseTo(0.05 - 0.1);
	}
	expect(live.current.market.rounds[1]?.deals[0]?.gain).toBeCloseTo(0.05);
	// The names and the note about older rounds stay, although this answer has no seller of ours.
	expect(live.current.market.accounts.get(seller)?.name).toBe("Bull");
	expect(live.current.market.isCut).toBe(true);
	await wait(5_000);
	expect(asked).toHaveLength(2);
	expect(ids(live)).toEqual(["1", "2", "3"]);
	expect(totals(live)).toEqual(once);
});

it("gets a round that began and ended while the worker of the server was behind", async () => {
	const missed = roundOf(4, NOW - 700, null, true);
	server.rounds = [second, first];
	server.asOf = NOW - 900;
	const live = use({ ...initial, asOf: NOW - 900 });
	await wait();
	expect(ids(live)).toEqual(["1", "2"]);
	server.rounds = [second, missed, first];
	server.asOf = NOW;
	await wait(5_000);
	expect(ids(live)).toEqual(["1", "4", "2"]);
	await wait(5_000);
	expect(ids(live)).toEqual(["1", "4", "2"]);
});

it("asks again only after a slow answer", async () => {
	server.delay = () => 12_000;
	const live = use();
	await wait(11_000);
	act(() => setHidden(false));
	expect(asked).toHaveLength(1);
	expect(ids(live)).toEqual(["1", "2"]);
	await wait(1_000);
	expect(ids(live)).toEqual(["1", "2", "3"]);
	await wait(4_999);
	expect(asked).toHaveLength(1);
	await wait(1);
	expect(asked).toHaveLength(2);
});

it("keeps the last numbers during a failure, says so after six and recovers", async () => {
	const live = use();
	await wait();
	const before = totals(live);
	server.fail = () => new Response(null, { status: 503 });
	await wait(15_000);
	server.fail = () => {
		throw new TypeError("Failed to fetch");
	};
	await wait(10_000);
	expect(asked).toHaveLength(6);
	expect(live.current.isLive).toBe(true);
	await wait(5_000);
	expect(live.current.isLive).toBe(false);
	expect(ids(live)).toEqual(["1", "2", "3"]);
	expect(totals(live)).toEqual(before);
	expect(live.current.now).toBe(NOW + 30);
	expect(live.current.market.now).toBe(NOW);
	server.fail = null;
	await wait(5_000);
	expect(live.current.isLive).toBe(true);
	expect(live.current.market.now).toBe(NOW + 35);
});

it("does not ask in a hidden tab and asks at once when it is back", async () => {
	const live = use();
	await wait();
	act(() => setHidden(true));
	await wait(600_000);
	expect(asked).toHaveLength(1);
	act(() => setHidden(false));
	await wait();
	expect(asked).toHaveLength(2);
	expect(live.current.market.now).toBe(NOW + 600);
	await wait(5_000);
	expect(asked).toHaveLength(3);
});

it("gives up the request and all timers when the page closes", async () => {
	server.delay = () => 1_000;
	const { unmount } = renderHook(() => {
		useMarket(initial);
		usePrices({ key: "84532/0x1/2" }, true);
	});
	await wait(500);
	unmount();
	expect(asked.map(({ isAborted }) => isAborted)).toEqual([true, true]);
	expect(vi.getTimerCount()).toBe(0);
	setHidden(false);
	await wait(60_000);
	expect(asked).toHaveLength(2);
});

it("never shows the late prices of another round", async () => {
	server.delay = (url) => (url.includes("/2/") ? 3_000 : 0);
	const { result, rerender } = renderHook(
		({ key }) => usePrices<{ url: string }>({ key }, true),
		{ initialProps: { key: "84532/0x1/2" } },
	);
	await wait(1_000);
	rerender({ key: "84532/0x1/3" });
	expect(asked[0]?.isAborted).toBe(true);
	expect(result.current).toBeUndefined();
	await wait();
	expect(result.current?.url).toBe("/api/rounds/84532/0x1/3/prices");
	await wait(4_000);
	expect(result.current?.url).toBe("/api/rounds/84532/0x1/3/prices");
	expect(asked.filter(({ url }) => url.includes("/2/"))).toHaveLength(1);
});

it("keeps one loop for the market and one for prices through tabs and cards", async () => {
	window.history.replaceState(null, "", "/deals");
	server.rounds = [third, second, first];
	render(
		<MarketScreen snapshot={initial} mcpAddress="https://example.invalid" />,
	);
	const open = async (link: HTMLElement) => {
		fireEvent.click(link);
		act(() => {
			window.dispatchEvent(new PopStateEvent("popstate"));
		});
		await wait(20_000);
	};
	const tab = (name: string) =>
		within(screen.getByRole("banner", { hidden: true })).getByRole("link", {
			name,
			// An open card hides the page behind it.
			hidden: true,
		});
	const prices = () => asked.filter(({ url }) => url.endsWith("/prices"));

	await wait(20_000);
	expect(prices()).toHaveLength(11);
	await open(tab("Sellers"));
	const card = document.querySelector<HTMLElement>('a[href*="/seller-"]');
	if (!card) throw new Error("No link to a seller");
	await open(card);
	expect(screen.getByRole("dialog")).toBeTruthy();
	await open(tab("Buyers"));
	expect(prices()).toHaveLength(11);
	await open(tab("Deals"));
	expect(prices()).toHaveLength(22);

	const times = asked
		.filter(({ url }) => url.startsWith("/api/market"))
		.map(({ at }) => at);
	expect(times).toHaveLength(21);
	for (const [index, at] of times.slice(1).entries())
		expect(at - (times[index] ?? 0)).toBe(5_000);
});
