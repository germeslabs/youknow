import { expect, it } from "vitest";
import { exactAmount, resultAmounts } from "./amounts";
import {
	activeFilters,
	applyFilters,
	defaultFilters,
	type Filterable,
	type FilterOptions,
} from "./filters";
import type { SellerRecord } from "./records";

const everything: FilterOptions = {
	sorts: ["price", "copies", "record"],
	records: true,
	boughtBefore: true,
};
const firstVersion: FilterOptions = {
	sorts: ["price", "copies"],
	records: false,
	boughtBefore: false,
};

function record(right: number, rounds = 10): SellerRecord {
	return {
		rounds,
		calls: 20,
		right,
		neverOpened: 0,
		averageScore: 0,
		recent: [],
	};
}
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
	expect(names(applyFilters(items, defaultFilters, firstVersion))).toEqual([
		"few left",
		"many left",
		"dear",
		"sold out",
	]);
});

it("ignores a filter and an order that the data does not allow", () => {
	const items = [item("a"), item("b", { price: 500_000n })];
	const filters = {
		...defaultFilters,
		sort: "record",
		goodRecord: true,
		boughtBefore: true,
	} as const;
	expect(activeFilters(filters, firstVersion)).toEqual([]);
	expect(names(applyFilters(items, filters, firstVersion))).toEqual(["b", "a"]);
});

it("ranks by record only sellers with enough rounds", () => {
	const items = [
		item("unknown"),
		item("lucky once", { record: record(20, 1) }),
		item("good", { record: record(11) }),
		item("better", { record: record(15) }),
		item("weak", { record: record(8) }),
	];
	const filters = { ...defaultFilters, sort: "record" } as const;
	expect(names(applyFilters(items, filters, everything)).slice(0, 3)).toEqual([
		"better",
		"good",
		"weak",
	]);
	// 11 of 20 is exactly 55%.
	expect(
		names(applyFilters(items, { ...filters, goodRecord: true }, everything)),
	).toEqual(["better", "good"]);
});

it("finds a coin, a part of an address and the short form of an address", () => {
	const address = "0x4f1b81ce91e90c7c67f7987254b634e1fe03a2c8";
	const items = [item(address), item("0x99", { symbols: ["BTC"] })];
	const find = (query: string) =>
		names(applyFilters(items, { ...defaultFilters, query }, firstVersion));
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
