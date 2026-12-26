import { expect, it, vi } from "vitest";
import { postEnvelope } from "./post-envelope";

const commitHash = `0x${"4".repeat(64)}` as const;
const body = {
	chainId: 84532,
	market: `0x${"A".repeat(40)}`,
	roundId: "1",
	seller: `0x${"1".repeat(40)}`,
	probs: [6200, 4500],
	salt: `0x${"2".repeat(64)}`,
};
const post = (value: unknown) =>
	new Request("http://localhost/api/envelopes", {
		method: "POST",
		body: typeof value === "string" ? value : JSON.stringify(value),
	});
const submit = vi.fn(async (input) => ({ ...input, commitHash }));

it("answers with the hash only", async () => {
	const response = await postEnvelope(submit, post(body));
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({ commitHash });
	expect(submit).toHaveBeenCalledWith({
		...body,
		market: body.market.toLowerCase(),
		roundId: 1n,
	});
});

it.each([
	["an address", { market: "0x1" }, "market"],
	["a round id as a number", { roundId: 1 }, "roundId"],
	["a probability that is not whole", { probs: [61.77] }, "probs.0"],
	["a missing salt", { salt: undefined }, "salt"],
	["a short salt", { salt: "0xfeedbeef" }, "salt"],
])("names the wrong field without its value: %s", async (_, change, field) => {
	const response = await postEnvelope(submit, post({ ...body, ...change }));
	const text = await response.text();
	expect(response.status).toBe(400);
	expect(text).toContain(field);
	expect(text).not.toMatch(/feedbeef|61\.77|6200/);
});

it("refuses a body that is not JSON", async () => {
	expect((await postEnvelope(submit, post("{"))).status).toBe(400);
});

it("does not show or log an unexpected error with the forecast", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const broken = async () => {
		throw new Error("disk is full");
	};
	const response = await postEnvelope(broken, post(body));
	expect(response.status).toBe(500);
	expect(await response.text()).not.toContain("disk");
	expect(log).toHaveBeenCalledOnce();
	const logged = log.mock.calls.flat().map(String).join();
	expect(logged).toContain("disk is full");
	expect(logged).not.toContain("6200");
	expect(logged).not.toContain(body.salt);
});
