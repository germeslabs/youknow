import { expect, it } from "vitest";
import { exactAmount, resultAmounts } from "./amounts";
import {
	activeFilters,
	applyFilters,
	defaultFilters,
	type Filterable,
	type MarketSort,
} from "./filters";

const sorts: readonly MarketSort[] = ["price", "copies"];

function item(seller: string, rest: Partial<Filterable> = {}): Filterable {
	return {
		seller,
		symbols: ["ETH", "SOL"],
		price: 1_000_000n,
		copiesLeft: 5,
		...rest,
	};
}
const names = (items: Filterable[]) => items.map(({ seller }) => seller);

it("sorts by price, then by copies left, and puts sold out forecasts last", () => {
	const items = [
		item("sold out", { copiesLeft: 0 }),
		item("dear", { price: 2_000_000n }),
		item("many left"),
		item("few left", { copiesLeft: 1 }),
	];
	expect(names(applyFilters(items, defaultFilters, sorts))).toEqual([
		"few left",
		"many left",
		"dear",
		"sold out",
	]);
});

it("sorts by copies left only where the data allows it, and keeps the order of equal items", () => {
	const items = [
		item("cheap", { price: 500_000n }),
		item("first of two", { copiesLeft: 1 }),
		item("second of two", { copiesLeft: 1 }),
	];
	const filters = { ...defaultFilters, sort: "copies" } as const;
	expect(names(applyFilters(items, filters, sorts))).toEqual([
		"first of two",
		"second of two",
		"cheap",
	]);
	expect(names(applyFilters(items, filters, ["price"]))[0]).toBe("cheap");
});

it("filters by a whole price and ignores any other number", () => {
	const items = [item("a"), item("b", { price: 1_000_001n })];
	const find = (maxPrice: number) =>
		names(applyFilters(items, { ...defaultFilters, maxPrice }, sorts));
	expect(find(1)).toEqual(["a"]);
	for (const wrong of [1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
		expect(find(wrong)).toEqual(["a", "b"]);
		expect(activeFilters({ ...defaultFilters, maxPrice: wrong })).toEqual([]);
	}
});

it("finds a coin, a part of an address and the short form of an address", () => {
	const address = "0x4f1b81ce91e90c7c67f7987254b634e1fe03a2c8";
	const items = [item(address), item("0x99", { symbols: ["BTC"] })];
	const find = (query: string) =>
		names(applyFilters(items, { ...defaultFilters, query }, sorts));
	expect(find("btc")).toEqual(["0x99"]);
	expect(find(" 81CE ")).toEqual([address]);
	expect(find("0x4f1b…a2c8")).toEqual([address]);
	expect(find("0x4f1b...ffff")).toEqual([]);
});

it("keeps every digit of a price and figures that add up", () => {
	expect(exactAmount(5_000_000n)).toBe("5.00");
	expect(exactAmount(1_234_567n)).toBe("1.234567");
	expect(exactAmount(5n)).toBe("0.000005");
	expect(resultAmounts(5_000_000n, 2_068_000n)).toMatchObject({
		back: "2.07",
		result: "−2.93",
		sign: -1,
	});
	expect(resultAmounts(5_000_000n, 12_520_000n).result).toBe("+7.52");
	expect(resultAmounts(5_000_000n, 5_000_000n).result).toBe("0.00");
	// Less than a cent came back: it is little, but not nothing.
	expect(resultAmounts(5_000n, 720n).back).toBe("0.00072");
});

it("computes a result before it rounds it", () => {
	// Rounded first, 1.01 back of 1.005 would look like a win.
	expect(resultAmounts(1_005_000n, 1_005_000n)).toEqual({
		back: "1.01",
		result: "0.00",
		sign: 0,
	});
	expect(resultAmounts(1_005_000n, 1_000_000n)).toMatchObject({
		result: "−0.005",
		sign: -1,
	});
	expect(resultAmounts(1_005_000n, 2_020_000n).result).toBe("+1.02");
	expect(resultAmounts(2_020_000n, 1_005_000n).result).toBe("−1.02");
});
