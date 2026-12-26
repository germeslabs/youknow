import { expect, it } from "vitest";
// @ts-expect-error A plain script without types.
import { mergeAbis } from "../scripts/merge-abis.mjs";

const event = { type: "event", name: "Sold", inputs: [{ name: "id", type: "uint256", indexed: true }] };
const read = { type: "function", name: "get", inputs: [], outputs: [{ name: "", type: "uint8" }], stateMutability: "view" };
const write = {
	type: "function",
	name: "commit",
	inputs: ["price", "collateral"].map((name) => ({ name, type: "uint256" })),
	outputs: [],
	stateMutability: "nonpayable",
};
const struct = (...fields: string[]) => ({
	name: "",
	type: "tuple[]",
	components: [
		{ name: "times", type: "tuple", components: fields.map((name) => ({ name, type: "uint64" })) },
	],
});
const extra = { type: "error", name: "OnlyInContract", inputs: [] };

it("adds what only the contract has, without the constructor", () => {
	const contract = [{ type: "constructor", inputs: [] }, event, read, extra];
	expect(mergeAbis([event, read], contract, [])).toEqual([event, read, extra]);
});

it("ignores the names of return values", () => {
	const named = { ...read, outputs: [{ name: "value", type: "uint8" }] };
	expect(mergeAbis([read], [named], [])).toEqual([read]);
});

it.each([
	["an event argument with another name", event, { ...event, inputs: [{ ...event.inputs[0], name: "roundId" }] }],
	["an event argument that is not indexed", event, { ...event, inputs: [{ ...event.inputs[0], indexed: false }] }],
	["an anonymous event", { ...event, anonymous: false }, { ...event, anonymous: true }],
	["swapped function arguments", write, { ...write, inputs: write.inputs.toReversed() }],
	[
		"swapped fields of a returned struct",
		{ ...read, outputs: [struct("start", "end")] },
		{ ...read, outputs: [struct("end", "start")] },
	],
	[
		"swapped fields of a struct argument",
		{ ...write, inputs: [struct("start", "end")] },
		{ ...write, inputs: [struct("end", "start")] },
	],
	["another return type", read, { ...read, outputs: [{ name: "", type: "uint256" }] }],
])("refuses %s", (_, declared, built) => {
	expect(() => mergeAbis([declared], [built], [])).toThrow("differ in");
});

it("refuses a declared item that the contract lacks, unless it is known to come later", () => {
	expect(() => mergeAbis([event, read], [event], [])).toThrow("function get()");
	expect(mergeAbis([event, read], [event], ["get"])).toEqual([event, read]);
});
