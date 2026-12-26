import { USDC_UNIT } from "./amounts";
import {
	compareRecords,
	GOOD_PERCENT,
	hasEnoughRounds,
	type SellerRecord,
	shareRight,
} from "./records";

export type MarketSort = "price" | "copies" | "record";

/** Plain values only, so that a page can keep them in the address. */
export type MarketFilters = {
	query: string;
	sort: MarketSort;
	/** Whole USDC, or null for any price. */
	maxPrice: number | null;
	/** Only sellers with enough rounds and enough right calls. */
	goodRecord: boolean;
	/** Only sellers this person bought from. */
	boughtBefore: boolean;
};

export const defaultFilters: MarketFilters = {
	query: "",
	sort: "price",
	maxPrice: null,
	goodRecord: false,
	boughtBefore: false,
};

/** What the data allows to choose. A filter that is not offered is never applied, also when the address has it. */
export type FilterOptions = {
	sorts: readonly MarketSort[];
	records: boolean;
	boughtBefore: boolean;
};

export type FilterKey = "query" | "maxPrice" | "goodRecord" | "boughtBefore";

export type Filterable = {
	seller: string;
	symbols: readonly string[];
	price?: bigint;
	copiesLeft?: number;
	record?: SellerRecord;
	boughtBefore?: boolean;
};

export function activeFilters(
	filters: MarketFilters,
	options: FilterOptions,
): FilterKey[] {
	const active: FilterKey[] = [];
	if (filters.query.trim()) active.push("query");
	if (filters.maxPrice !== null) active.push("maxPrice");
	if (filters.goodRecord && options.records) active.push("goodRecord");
	if (filters.boughtBefore && options.boughtBefore) active.push("boughtBefore");
	return active;
}

export function withoutFilter(
	filters: MarketFilters,
	key: FilterKey,
): MarketFilters {
	return { ...filters, [key]: defaultFilters[key] };
}

/** Takes away the search and the filters. The order stays as the person chose it. */
export function clearFilters(filters: MarketFilters): MarketFilters {
	return { ...defaultFilters, sort: filters.sort };
}

export function sortOf(
	filters: MarketFilters,
	{ sorts }: FilterOptions,
): MarketSort | undefined {
	return sorts.includes(filters.sort) ? filters.sort : sorts[0];
}

/** A coin, a part of an address, or the short form of an address as the page shows it. */
function matches({ seller, symbols }: Filterable, query: string): boolean {
	const text = query.trim().toLowerCase();
	if (symbols.some((symbol) => symbol.toLowerCase().startsWith(text)))
		return true;
	const address = seller.toLowerCase();
	const [start = "", end, ...rest] = text.split(/…|\.{3}/);
	return end === undefined || rest.length > 0
		? address.includes(text)
		: address.startsWith(start) && address.endsWith(end);
}

/** Sold out offers always come last: nobody can buy them. Items that are equal keep their order. */
export function applyFilters<Item extends Filterable>(
	items: readonly Item[],
	filters: MarketFilters,
	options: FilterOptions,
): Item[] {
	const active = activeFilters(filters, options);
	const sort = sortOf(filters, options);
	const limit =
		filters.maxPrice === null ? null : BigInt(filters.maxPrice) * USDC_UNIT;

	const byPrice = (a: Item, b: Item) => {
		// A seller with nothing on sale has no price and comes after the others.
		if (a.price === undefined || b.price === undefined)
			return Number(a.price === undefined) - Number(b.price === undefined);
		return a.price < b.price ? -1 : a.price > b.price ? 1 : 0;
	};
	const byCopies = (a: Item, b: Item) =>
		(a.copiesLeft ?? 0) - (b.copiesLeft ?? 0);
	const order = {
		price: (a: Item, b: Item) => byPrice(a, b) || byCopies(a, b),
		copies: (a: Item, b: Item) => byCopies(a, b) || byPrice(a, b),
		record: (a: Item, b: Item) =>
			compareRecords(a.record, b.record) || byPrice(a, b),
	};

	const found = items.filter(
		(item) =>
			(!active.includes("query") || matches(item, filters.query)) &&
			(limit === null || (item.price !== undefined && item.price <= limit)) &&
			(!active.includes("goodRecord") ||
				(item.record !== undefined &&
					hasEnoughRounds(item.record) &&
					shareRight(item.record) * 100 >= GOOD_PERCENT)) &&
			(!active.includes("boughtBefore") || item.boughtBefore === true),
	);
	if (!sort) return found;
	return found.sort(
		(a, b) =>
			Number(a.copiesLeft === 0) - Number(b.copiesLeft === 0) ||
			order[sort](a, b),
	);
}
