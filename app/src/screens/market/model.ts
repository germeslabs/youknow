import type { MarketRound, MarketSnapshot } from "#/features/rounds";

/** Amounts are in USDC, shares and probabilities in percent. */
export type Deal = {
	entry: Entry;
	buyer: string;
	time: number;
	price: number;
	/** What came back. Null until the result is final. */
	back: number | null;
	/** What came back minus the price, 0 until the result is final. */
	gain: number;
};

export type Entry = {
	/** Its place in the address of the page. */
	key: string;
	id: string;
	seller: string;
	price: number;
	maxCopies: number;
	isReady: boolean;
	/** The chance that each coin rises. Null until the forecast is public. */
	probs: number[] | null;
	/** The part of the price that the seller earns, below zero when the seller pays. Null until it is final. */
	score: number | null;
	round: Round;
	deals: Deal[];
};

export type Round = Omit<MarketRound, "entries"> & {
	key: string;
	entries: Entry[];
	deals: Deal[];
	/** Every buyer has a final result. */
	isPaid: boolean;
};

export type Account = {
	address: string;
	name: string;
	/** One of our own test agents. */
	isOurs: boolean;
	entries: Entry[];
	sold: Deal[];
	bought: Deal[];
	/** One call for each coin with a side, in finished rounds. */
	calls: number;
	rightCalls: number;
	/** Percent of right calls, 0 without calls. */
	share: number;
	/** The same calls by the symbol of the coin. */
	coins: Map<string, { calls: number; rightCalls: number }>;
};

/** Only a list that also has somebody else marks our own agents. */
export const hasOutside = (accounts: readonly Account[]) =>
	accounts.some(({ isOurs }) => !isOurs);

export type Market = {
	/** The time of the data, in seconds since 1970. */
	now: number;
	isCut: boolean;
	/** From the oldest to the newest start. */
	rounds: Round[];
	entries: Map<string, Entry>;
	accounts: Map<string, Account>;
	sellers: Account[];
	buyers: Account[];
	/** Newest first. */
	deals: Deal[];
	/** Deals with a final result. */
	closed: Deal[];
};

export const sum = <Item>(
	items: readonly Item[],
	value: (item: Item) => number,
) => items.reduce((total, item) => total + value(item), 0);

/** The prices start at 0.05 USDC, so a difference below this is rounding and not a result. */
export const isGain = (value: number) => value > 0.0005;

/** The same rule as in the API of the site: more came back than was paid. */
export const paidExtra = ({ back, gain }: Deal) => back !== null && gain > 1e-7;

export function toMarket(snapshot: MarketSnapshot): Market {
	const accounts = new Map<string, Account>();
	const accountOf = (address: string) => {
		const known = accounts.get(address);
		if (known) return known;
		const testName = (snapshot.testWallets as Record<string, string>)[address];
		const account: Account = {
			address,
			name: testName ? shortName(testName) : shortAddress(address),
			isOurs: testName !== undefined,
			entries: [],
			sold: [],
			bought: [],
			calls: 0,
			rightCalls: 0,
			share: 0,
			coins: new Map(),
		};
		accounts.set(address, account);
		return account;
	};
	const rounds = snapshot.rounds
		.map(toRound)
		.sort((one, other) => one.start - other.start || one.end - other.end);
	const entries = new Map<string, Entry>();
	for (const round of rounds)
		for (const entry of round.entries) {
			entries.set(entry.key, entry);
			const seller = accountOf(entry.seller);
			seller.entries.push(entry);
			seller.sold.push(...entry.deals);
			for (const [index, right] of callsOf(entry).entries()) {
				const symbol = round.assets[index]?.symbol;
				if (right === null || symbol === undefined) continue;
				const coin = seller.coins.get(symbol) ?? { calls: 0, rightCalls: 0 };
				seller.coins.set(symbol, coin);
				seller.calls++;
				coin.calls++;
				if (!right) continue;
				seller.rightCalls++;
				coin.rightCalls++;
			}
			for (const deal of entry.deals) accountOf(deal.buyer).bought.push(deal);
		}
	for (const account of accounts.values())
		if (account.calls)
			account.share = (account.rightCalls / account.calls) * 100;
	const deals = rounds
		.flatMap((round) => round.deals)
		.sort((one, other) => other.time - one.time);
	const all = [...accounts.values()];
	return {
		now: snapshot.now,
		isCut: snapshot.isCut,
		rounds,
		entries,
		accounts,
		sellers: all.filter(({ entries }) => entries.length > 0),
		buyers: all.filter(({ bought }) => bought.length > 0),
		deals,
		closed: deals.filter(({ back }) => back !== null),
	};
}

function toRound(source: MarketRound): Round {
	const round: Round = {
		...source,
		key: `${source.chainId}/${source.market}/${source.roundId}`,
		entries: [],
		deals: [],
		isPaid: true,
	};
	for (const from of source.entries) {
		const price = from.price / 1e6;
		const entry: Entry = {
			key: `${from.entryId}-${source.market.slice(2, 8)}`,
			id: from.entryId,
			seller: from.seller,
			price,
			maxCopies: from.maxCopies,
			isReady: from.envelopeReady,
			probs: from.probs?.map((value) => value / 100) ?? null,
			score: from.score,
			round,
			deals: [],
		};
		entry.deals = from.purchases.map(({ buyer, time, back }) => ({
			entry,
			buyer,
			time,
			price,
			back: back === null ? null : back / 1e6,
			gain: back === null ? 0 : back / 1e6 - price,
		}));
		round.entries.push(entry);
		round.deals.push(...entry.deals);
	}
	round.isPaid = round.deals.every(({ back }) => back !== null);
	return round;
}

/** "youknow test seller: bull" is Bull, "youknow test buyer 2" is Test buyer 2. */
function shortName(name: string) {
	const short = name.replace(/^youknow test seller: |^youknow /, "");
	return short.charAt(0).toUpperCase() + short.slice(1);
}

const shortAddress = (address: string) =>
	`${address.slice(0, 6)}…${address.slice(-4)}`;

/** From 45 to 55% the seller takes no side: docs/specs/backend.md, section 7. */
const hasSide = (chance: number) => chance < 45 || chance > 55;

/** For each coin whether the seller was right, null without a side or a result. */
export function callsOf({ probs, score, round }: Entry): (boolean | null)[] {
	if (!probs || score === null || round.isVoided) return [];
	return probs.map((chance, index) => {
		const up = round.assets[index]?.up ?? null;
		return up === null || !hasSide(chance) ? null : chance > 50 === up;
	});
}

export type Stage = "sale" | "shut" | "run" | "wait" | "done" | "void";

/** Our server sells until 30 seconds before the start: docs/specs/mcp.md. */
export const SALE_ENDS = 30;

export function stageOf(round: Round, now: number): Stage {
	if (round.isVoided) return "void";
	if (now < round.start - SALE_ENDS) return "sale";
	if (now < round.start) return "shut";
	if (now < round.end) return "run";
	return round.isSettled ? "done" : "wait";
}

/** A forecast is done only after it was opened, or when it is too late for that. */
export function entryStage(entry: Entry, now: number): Stage {
	const stage = stageOf(entry.round, now);
	if (stage === "void") return stage;
	if (entry.score !== null) return "done";
	return stage === "done" ? "wait" : stage;
}

export const canBuy = (entry: Entry, now: number) =>
	entry.isReady &&
	entryStage(entry, now) === "sale" &&
	entry.maxCopies > entry.deals.length;

/** So long after its end a round stays on the first screen, to show how it ended. */
const RESULT_STAYS = 180;

/** The round of the first screen: one that has just ended, else the running one that ends first, else the last one. */
export function mainRound({ rounds }: Market, now: number): Round | undefined {
	const held = rounds.filter(({ isVoided }) => !isVoided);
	const running = held
		.filter(({ start, end }) => start <= now && now < end)
		.sort((one, other) => one.end - other.end)[0];
	const past = held
		.filter(({ end }) => end <= now)
		.sort((one, other) => one.end - other.end)
		.at(-1);
	const isFresh = past !== undefined && now < past.end + RESULT_STAYS;
	if (past && isFresh && !(running && running.start > past.end)) return past;
	return running ?? past ?? held[0];
}

/** The next round that still sells, best one with forecasts in it. */
export function nextRound({ rounds }: Market, now: number): Round | undefined {
	const open = rounds.filter((round) => stageOf(round, now) === "sale");
	return open.find(({ entries }) => entries.length > 0) ?? open[0];
}

export type Totals = { deals: number; extra: number; gain: number };

export const totalsOf = (deals: readonly Deal[]): Totals => ({
	deals: deals.length,
	extra: deals.filter(paidExtra).length,
	gain: sum(deals, ({ gain }) => gain),
});

/** The same totals for each seller the deals were with. */
export function bySeller(deals: readonly Deal[]) {
	const groups = new Map<string, Deal[]>();
	for (const deal of deals) {
		const group = groups.get(deal.entry.seller);
		if (group) group.push(deal);
		else groups.set(deal.entry.seller, [deal]);
	}
	return [...groups].map(([seller, group]) => ({ seller, ...totalsOf(group) }));
}

/** The finished forecasts of a seller, oldest first. */
export const pastOf = ({ entries }: Account) =>
	entries.filter(({ score, round }) => score !== null && !round.isVoided);

/** The last rounds in which the seller took a side, the oldest first, with the calls that count. */
export const lastCalls = (seller: Account, count: number) =>
	pastOf(seller)
		.sort((one, other) => one.round.end - other.round.end)
		.map((entry) => {
			const calls = callsOf(entry).filter((right) => right !== null);
			return {
				entry,
				calls: calls.length,
				rightCalls: calls.filter(Boolean).length,
			};
		})
		.filter(({ calls }) => calls > 0)
		.slice(-count);

/** The share of right calls after each round, in percent, from the first round with enough calls to say something. */
export function shareByRound(seller: Account, enough: number): number[] {
	let [calls, right] = [0, 0];
	return lastCalls(seller, Number.POSITIVE_INFINITY).flatMap((round) => {
		calls += round.calls;
		right += round.rightCalls;
		return calls < enough ? [] : [(right / calls) * 100];
	});
}

/** How sure the seller was on average, in percent, over the calls that count. */
export function sureOf(seller: Account): number {
	const chances = pastOf(seller).flatMap((entry) =>
		callsOf(entry).flatMap((right, i) =>
			right === null ? [] : (entry.probs?.[i] ?? []),
		),
	);
	return (
		sum(chances, (chance) => Math.max(chance, 100 - chance)) /
		(chances.length || 1)
	);
}

/** So many percent between what a seller says and how often it is right are not bad luck any more. */
const TOO_SURE = 15;

export const isTooSure = ({ share }: Account, sure: number) =>
	sure - share >= TOO_SURE;

/** What the buyers of a round got on top of their prices, in USDC. */
export const extraOf = ({ deals }: Round) =>
	sum(deals, ({ gain }) => Math.max(0, gain));
