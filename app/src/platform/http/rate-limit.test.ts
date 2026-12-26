import { expect, it } from "vitest";
import { clientNetwork, createRateLimit } from "./rate-limit";

const from = (address: string) => new Headers({ "x-forwarded-for": address });

function setup() {
	let time = 0;
	const check = createRateLimit(
		{ now: () => new Date(time) },
		{ read: 3, write: 2 },
	);
	return { check, wait: (ms: number) => (time += ms) };
}

it("refuses requests above the limit until the next minute", () => {
	const { check, wait } = setup();
	check(from("1.1.1.1"), "write");
	check(from("1.1.1.1"), "write");
	expect(() => check(from("1.1.1.1"), "write")).toThrow("Too many");
	wait(60_000);
	expect(() => check(from("1.1.1.1"), "write")).not.toThrow();
});

it("counts addresses and kinds apart", () => {
	const { check } = setup();
	for (let read = 0; read < 3; read++) check(from("1.1.1.1"), "read");
	expect(() => check(from("1.1.1.1"), "write")).not.toThrow();
	expect(() => check(from("2.2.2.2"), "read")).not.toThrow();
});

it("is not fooled by an address the caller made up", () => {
	const { check } = setup();
	check(from("9.9.9.1, 1.1.1.1"), "write");
	check(from("9.9.9.2, 1.1.1.1"), "write");
	expect(() => check(from("9.9.9.3, 1.1.1.1"), "write")).toThrow("Too many");
});

it.each([
	["2001:db8:1:2:aaaa::1", "2001:db8:1:2"],
	["2001:0db8:1:2::ffff", "2001:db8:1:2"],
	["2001:db8::1", "2001:db8:0:0"],
	["::1", "0:0:0:0"],
	["::ffff:1.2.3.4", "1.2.3.4"],
])("counts %s as %s", (address, network) => {
	expect(clientNetwork(from(address))).toBe(network);
});
