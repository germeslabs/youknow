import {
	assetScore,
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	SCORE_SCALE,
	UNREVEALED_SCORE,
} from "@youknow/shared";
import {
	exactAmount,
	resultAmounts,
	type SellerRecord,
} from "#/features/market";
import type { Asset } from "#/features/product-display";
import type {
	AgentWallet,
	Deal,
	DealNoteProps,
	FinishedForecast,
	FinishedRound,
	ListedSeller,
	MarketForecast,
	MarketRound,
	SellerResult,
	WalletProvider,
} from "#/widgets/market";

/* Invented rounds and sellers. Amounts and records are computed from the invented forecasts, so they agree. */

const MINUTE = 60;
const eth = { symbol: "ETH", icon: "eth" } as const satisfies Asset;
const sol = { symbol: "SOL", icon: "sol" } as const satisfies Asset;
const btc = { symbol: "BTC" } as const satisfies Asset;
const pair = [eth, sol];

/** The same number from 0 to 1 for the same words, so that the server and the browser draw one page. */
function pick(...words: (string | number)[]): number {
	let hash = 2_166_136_261;
	for (const letter of words.join(" "))
		hash = Math.imul(hash ^ letter.charCodeAt(0), 16_777_619);
	hash = Math.imul(hash ^ (hash >>> 15), 2_246_822_507);
	return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

const sellers = Array.from({ length: 24 }, (_, seller) => {
	const digits = Array.from({ length: 40 }, (_, place) =>
		Math.floor(pick("address", seller, place) * 16).toString(16),
	);
	return `0x${digits.join("")}`;
});
/** The last two sellers are here for the first time. */
const isNew = (seller: number) => seller >= sellers.length - 2;
const priceOf = (seller: number) =>
	BigInt([5, 2, 1, 2, 2, 3, 3, 5, 8, 10][seller % 10] ?? 1) * 1_000_000n;

type PastRoundData = FinishedRound & { up: readonly boolean[] };

const hour = (start: number) => String(start).padStart(2, "0");
/** The latest first. Coins differ from round to round. */
const finished: PastRoundData[] = Array.from({ length: 12 }, (_, index) => {
	const start = 12 - index;
	const assets = start === 11 ? [btc, eth] : start === 8 ? [sol] : pair;
	const moves = assets.map(({ symbol }) => pick("move", start, symbol) * 2 - 1);
	return {
		id: String(start),
		assets,
		time: `${hour(start)}:00 to ${hour(start)}:55`,
		changes: start === 9 ? null : moves.map((move) => move.toFixed(2)),
		up: moves.map((move) => Number(move.toFixed(2)) > 0),
	};
});

/** The seller's part of the price, rounded down like in the contract. Negative when the seller pays. */
function shareOf(price: bigint, score: bigint): bigint {
	const product = price * score;
	const share = product / SCORE_SCALE;
	return product % SCORE_SCALE < 0n ? share - 1n : share;
}

function resultOf(seller: number, round: PastRoundData) {
	const neverOpened = pick("lost", seller, round.id) > 0.96;
	const calls = round.assets.map(({ symbol }, index) => {
		const up = round.up[index] ?? false;
		const right = pick("right", seller, round.id, symbol) < 0.68 - seller / 60;
		const sure = 5600 + Math.floor(pick("sure", seller, round.id) * 24) * 100;
		const score = assetScore(right === up ? sure : 10_000 - sure, up);
		return { symbol, right, score, up: right === up, confidence: sure / 100 };
	});
	const price = priceOf(seller);
	const isCancelled = round.changes === null;
	const score = isCancelled
		? 0n
		: neverOpened
			? UNREVEALED_SCORE
			: calls.reduce((sum, call) => sum + call.score, 0n) /
				BigInt(calls.length);
	return { calls, price, isCancelled, neverOpened, score };
}

function forecastOf(seller: number, round: PastRoundData): FinishedForecast {
	const { calls, price, isCancelled, neverOpened, score } = resultOf(
		seller,
		round,
	);
	return {
		id: `${round.id}-${seller}`,
		seller: sellers[seller] ?? "",
		price,
		back: price - shareOf(price, score),
		outcome: isCancelled
			? "cancelled"
			: neverOpened
				? "never-opened"
				: { calls: calls.length, right: calls.filter((c) => c.right).length },
		href: "/prototype.html?s=r2",
	};
}

function recordOf(seller: number): SellerRecord {
	const past = isNew(seller)
		? []
		: finished.map((round) => ({ round, ...resultOf(seller, round) }));
	const scored = past.filter((result) => !result.isCancelled);
	const opened = scored.filter((result) => !result.neverOpened);
	const calls = scored.flatMap((result) => result.calls);
	const right = opened.flatMap((result) =>
		result.calls.filter((call) => call.right),
	);
	const total = scored.reduce((sum, { score }) => sum + score, 0n);
	return {
		rounds: scored.length,
		calls: calls.length,
		right: right.length,
		neverOpened: scored.length - opened.length,
		averageScore:
			scored.length === 0
				? 0
				: Number((total * 100n) / SCORE_SCALE) / scored.length,
		recent: past
			.slice(0, 8)
			.reverse()
			.map((result) => ({
				id: result.round.id,
				calls: result.calls.map(({ symbol, right }) => ({
					symbol,
					result: result.isCancelled
						? "no-side"
						: result.neverOpened
							? "never-opened"
							: right
								? "right"
								: "wrong",
				})),
			})),
	};
}

const boughtFrom = [0, 1, 4, 7];

function listing(
	seller: number,
	round: string,
	{ withRecords }: { withRecords: boolean },
): MarketForecast {
	const copies = 3 + Math.floor(pick("copies", seller) * 18);
	return {
		id: `${round}-${seller}`,
		seller: sellers[seller] ?? "",
		price: priceOf(seller),
		copies,
		sold:
			seller === 6 ? copies : Math.floor(pick("sold", seller, round) * copies),
		isBought: seller === 1,
		boughtBefore: boughtFrom.includes(seller),
		record: withRecords ? recordOf(seller) : undefined,
		href: "/prototype.html?s=b1",
	};
}

const everyone = sellers.map((_, seller) => seller);

export function saleRound(now: number): MarketRound {
	return {
		id: "14",
		assets: pair,
		time: "14:00 to 14:55",
		salesCloseAt: now + 12 * MINUTE,
		startAt: now + 12 * MINUTE + 30,
		endAt: now + 67 * MINUTE,
	};
}

export function runningRound(now: number): MarketRound {
	return {
		id: "13",
		assets: [btc, eth, sol],
		time: "13:00 to 13:55",
		salesCloseAt: now - 48 * MINUTE,
		startAt: now - 47 * MINUTE,
		endAt: now + 8 * MINUTE,
	};
}

export function forecastsFor(
	round: string,
	options: { withRecords: boolean },
): MarketForecast[] {
	return everyone.map((seller) => listing(seller, round, options));
}

export const finishedRounds: readonly FinishedRound[] = finished;

export function finishedRound(
	id: string,
	{ withRecords }: { withRecords: boolean },
) {
	const round = finished.find((item) => item.id === id);
	if (!round) return null;
	return {
		round,
		forecasts: everyone
			.filter((seller) => !isNew(seller))
			.map((seller) => ({
				...forecastOf(seller, round),
				boughtBefore: boughtFrom.includes(seller),
				record: withRecords ? recordOf(seller) : undefined,
			})),
	};
}

export function listedSellers(withRecords: boolean): ListedSeller[] {
	return everyone.map((seller) => ({
		address: sellers[seller] ?? "",
		// One seller of the list takes a break.
		offer: seller === 3 ? undefined : { assets: pair, price: priceOf(seller) },
		record: withRecords ? recordOf(seller) : undefined,
		boughtBefore: boughtFrom.includes(seller),
		href: "/prototype.html?s=g5",
	}));
}

export function sellerExample(
	kind: "experienced" | "new" | "unknown",
	now: number,
) {
	const seller = kind === "experienced" ? 0 : sellers.length - 1;
	const { price, copies, sold, href } = listing(seller, "14", {
		withRecords: false,
	});
	const results: SellerResult[] = isNew(seller)
		? []
		: finished.map((round) => {
				const { id, back, outcome, href } = forecastOf(seller, round);
				return {
					id,
					round: round.id,
					answers:
						typeof outcome === "string"
							? undefined
							: resultOf(seller, round).calls,
					assets: round.assets,
					time: round.time,
					price,
					back,
					outcome,
					href,
				};
			});
	return {
		address: sellers[seller] ?? "",
		name: kind === "experienced" ? "Meridian" : undefined,
		description: kind === "experienced" ? "Hourly momentum model." : undefined,
		sellersHref: "#market-sellers",
		offer: { round: saleRound(now), price, copiesLeft: copies - sold, href },
		others: [1, 2, 4].map((index, i) => {
			const other = listing(index, "14", { withRecords: kind !== "unknown" });
			return {
				name: ["Slowhand", "Plumb", "Lantern"][i],
				address: other.seller,
				price: other.price,
				copiesLeft: other.copies - other.sold,
				record: other.record,
				href: other.href,
			};
		}),
		// Before the backend counts results there is neither a record nor a list.
		record: kind === "unknown" ? undefined : recordOf(seller),
		results: kind === "unknown" ? undefined : results,
	};
}

const myWallet = "0x4f1b81ce91e90c7c67f7987254b634e1fe03a2c8";

const copyPrice = priceOf(2);
const offeredCopies = 3n;
const deposit = (copyPrice * COLLATERAL_NUM * offeredCopies) / COLLATERAL_DEN;

/** Three copies of an own forecast. All of the deposit was locked, and the result comes from every copy. */
function ownForecast(round: PastRoundData): Deal {
	const { score } = resultOf(2, round);
	return {
		id: `own-${round.id}`,
		kind: "sold",
		seller: myWallet,
		assets: round.assets,
		time: round.time,
		state: {
			kind: "finished",
			outcome: forecastOf(2, round).outcome,
			paid: deposit,
			back: deposit + offeredCopies * shareOf(copyPrice, score),
		},
		href: "/prototype.html?s=s6",
	};
}

export function myDeals(now: number): Deal[] {
	const [sale, running] = [saleRound(now), runningRound(now)];
	const active: Deal[] = [
		{
			id: "14-1",
			name: "Slowhand",
			held: priceOf(1),
			kind: "bought",
			seller: sellers[1] ?? "",
			assets: sale.assets,
			time: sale.time,
			state: { kind: "waiting", opensAt: sale.startAt },
			href: "/prototype.html?s=b5",
		},
		{
			id: "13-0",
			name: "Meridian",
			held: priceOf(0),
			confidence: 70,
			kind: "bought",
			seller: sellers[0] ?? "",
			assets: running.assets,
			time: running.time,
			state: { kind: "running", endsAt: running.endAt },
			href: "/prototype.html?s=b6",
		},
	];
	const bought = finished.slice(0, 9).map((round, index): Deal => {
		const { id, seller, price, back, outcome, href } = forecastOf(
			boughtFrom[index % boughtFrom.length] ?? 0,
			round,
		);
		return {
			id,
			kind: "bought",
			seller,
			assets: round.assets,
			time: round.time,
			state: { kind: "finished", outcome, paid: price, back },
			href,
		};
	});
	return [...active, ...finished.slice(1, 2).map(ownForecast), ...bought];
}

const claude = "0x9b21e7add841be71fd3649c6e866a2b9e4c777e0";
export function sampleWallets(now: number, icon: WalletProvider) {
	const running = runningRound(now);
	const history = myDeals(now).filter(
		(deal) => deal.kind === "bought" && deal.state.kind === "finished",
	);
	const agents: AgentWallet[] = [
		{
			name: "Claude Code",
			address: claude,
			icon: "code",
			balance: 14_960_000n,
			taskHref: "/prototype.html?s=a6",
			deals: [
				{
					kind: "sold",
					id: "13-agent",
					seller: claude,
					copiesSold: "2 of 3 copies sold",
					held: deposit,
					assets: running.assets,
					time: running.time,
					state: { kind: "running", endsAt: running.endAt },
					href: "/prototype.html?s=s5",
				},
				{
					kind: "bought",
					id: "13-2",
					name: "Plumb",
					seller: sellers[2] ?? "",
					held: priceOf(2),
					assets: running.assets,
					time: running.time,
					state: { kind: "running", endsAt: running.endAt },
					href: "/prototype.html?s=b6",
				},
				...history.slice(0, 3),
			],
		},
		{
			name: "Codex",
			address: "0x5c07af8492fa91291c68aa852c27b2ccfe2677e0",
			icon: "codex",
			balance: 19_220_000n,
			taskHref: "/prototype.html?s=a6",
			deals: [],
		},
	];
	return { owner: { address: myWallet, icon, balance: 26_800_000n }, agents };
}

export function visitorNotes(now: number): DealNoteProps[] {
	const history = myDeals(now);
	const bought = history.find(
		(deal) =>
			deal.kind === "bought" &&
			deal.state.kind === "finished" &&
			deal.state.back > deal.state.paid,
	);
	const sold = history.find((deal) => deal.kind === "sold");
	if (bought?.state.kind !== "finished" || sold?.state.kind !== "finished")
		return [];
	return [
		{
			paper: "navy",
			address: sellers[0] ?? "",
			title: "Meridian",
			detail: `Bought for ${exactAmount(priceOf(0))}`,
			value: "12:40",
			caption: "until it opens",
		},
		{
			paper: 80,
			address: bought.seller,
			title: "A buyer’s forecast",
			detail: `Bought for ${exactAmount(bought.state.paid)}`,
			value: resultAmounts(bought.state.paid, bought.state.back).back,
			caption: "came back",
		},
		{
			paper: 60,
			address: myWallet,
			title: "Your own forecast",
			detail: "3 of 3 copies sold",
			value: resultAmounts(sold.state.paid, sold.state.back).result,
			caption: "your result",
		},
	];
}
