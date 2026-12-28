import { expect, it } from "vitest";
import { buyers, groups, readyGroups, sellers } from "../src/members";

it("keeps all 25 names unique, including the first five, and limits each buyer to three sellers", () => {
	const names = groups.flatMap(group => [...group.sellers, ...group.buyers]);
	expect(new Set(names).size).toBe(25);
	expect(groups[0]).toEqual({ id: 1, sellers: ["TREND", "CONTRARIAN", "CAREFUL"], buyers: ["BUYER_1", "BUYER_2"] });
	expect(groups.flatMap(group => group.sellers)).toEqual(sellers.map(s => s.name));
	expect(groups.flatMap(group => group.buyers)).toEqual(buyers);
	expect(groups.reduce((total, group) => total + group.sellers.length * group.buyers.length, 0)).toBe(30);
	expect(readyGroups(new Set(names))).toHaveLength(5);
});

it("only enables fully funded groups even when they are funded out of order", () => {
	const funded = new Set(["TREND", "CONTRARIAN", "CAREFUL", "BUYER_1"]);
	expect(readyGroups(funded)).toHaveLength(0);
	for (const name of [...groups[4]!.sellers, ...groups[4]!.buyers]) funded.add(name);
	expect(readyGroups(funded).map(group => group.id)).toEqual([5]);
	funded.add("BUYER_2");
	expect(readyGroups(funded).map(group => group.id)).toEqual([1, 5]);
});
