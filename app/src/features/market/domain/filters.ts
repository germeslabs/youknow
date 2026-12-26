import { USDC_UNIT } from "./amounts";

export type MarketSort = "price" | "copies";

/** Plain values only, so that a page can keep them in the address. */
export type MarketFilters = {
	query: string;
	sort: MarketSort;
	/** Whole USDC, or null for any price. */
	maxPrice: number | null;
};

export const defaultFilters: MarketFilters = {
	query: "",
	sort: "price",
	maxPrice: null,
};

export type FilterKey = "query" | "maxPrice";

export type Filterable = {
	seller: string;
	symbols: readonly string[];
	price?: bigint;
	copiesLeft?: number;
};

/** The highest price to show. It can come from the address of a page, so anything but whole USDC is ignored. */
export function priceLimit({ maxPrice }: MarketFilters): number | null {
	return maxPrice !== null && Number.isSafeInteger(maxPrice) && maxPrice > 0
		? maxPrice
		: null;
}

export function activeFilters(filters: MarketFilters): FilterKey[] {
	const active: FilterKey[] = [];
	if (filters.query.trim()) active.push("query");
	if (priceLimit(filters) !== null) active.push("maxPrice");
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
	sorts: readonly MarketSort[],
): MarketSort {
	return sorts.includes(filters.sort) ? filters.sort : "price";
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

type Offer = Pick<Filterable, "price" | "copiesLeft">;

function byPrice(a: Offer, b: Offer) {
	// A seller with nothing on sale has no price and comes after the others.
	if (a.price === undefined || b.price === undefined)
		return Number(a.price === undefined) - Number(b.price === undefined);
	return a.price < b.price ? -1 : a.price > b.price ? 1 : 0;
}
const byCopies = (a: Offer, b: Offer) =>
	(a.copiesLeft ?? 0) - (b.copiesLeft ?? 0);

/**
 * By price, then by copies left with the fewest first, or the other way round. Sold out offers always come last:
 * nobody can buy them. Items that are equal in both keep their order.
 */
export const compareOffers =
	(sort: MarketSort = "price") =>
	(a: Offer, b: Offer) =>
		Number(a.copiesLeft === 0) - Number(b.copiesLeft === 0) ||
		(sort === "copies"
			? byCopies(a, b) || byPrice(a, b)
			: byPrice(a, b) || byCopies(a, b));

export function applyFilters<Item extends Filterable>(
	items: readonly Item[],
	filters: MarketFilters,
	sorts: readonly MarketSort[],
): Item[] {
	const maxPrice = priceLimit(filters);
	const limit = maxPrice === null ? null : BigInt(maxPrice) * USDC_UNIT;
	return items
		.filter(
			(item) =>
				(!filters.query.trim() || matches(item, filters.query)) &&
				(limit === null || (item.price !== undefined && item.price <= limit)),
		)
		.sort(compareOffers(sortOf(filters, sorts)));
}
