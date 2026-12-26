import { expect, it, vi } from "vitest";
import { tooMany } from "#/core/errors/app-error";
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
const post = (value: unknown, headers: Record<string, string> = {}) =>
	new Request("http://localhost/api/envelopes", {
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: typeof value === "string" ? value : JSON.stringify(value),
	});
const submitEnvelope = vi.fn(async (input) => ({ ...input, commitHash }));
const deps = { checkRate: () => {}, submitEnvelope };

it("answers with the hash only", async () => {
	const response = await postEnvelope(deps, post(body));
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({ commitHash });
	expect(submitEnvelope).toHaveBeenCalledWith(
		{
			...body,
			market: body.market.toLowerCase(),
			roundId: 1n,
		},
		"direct",
	);
});

it.each([
	["an address", { market: "0x1" }, "market"],
	["a round id as a number", { roundId: 1 }, "roundId"],
	["a probability that is not whole", { probs: [61.77] }, "probs.0"],
	["a missing salt", { salt: undefined }, "salt"],
	["a short salt", { salt: "0xfeedbeef" }, "salt"],
])("names the wrong field without its value: %s", async (_, change, field) => {
	const response = await postEnvelope(deps, post({ ...body, ...change }));
	const text = await response.text();
	expect(response.status).toBe(400);
	expect(text).toContain(field);
	expect(text).not.toMatch(/feedbeef|61\.77|6200/);
});

it("refuses a body that is not JSON", async () => {
	expect((await postEnvelope(deps, post("{"))).status).toBe(400);
});

it.each([
	["plain text", { "content-type": "text/plain" }, 415],
	["a page of another site", { origin: "https://evil.example" }, 403],
])(
	"does not store a forecast sent as or from %s",
	async (_, headers, status) => {
		submitEnvelope.mockClear();
		const response = await postEnvelope(deps, post(body, headers));
		expect(response.status).toBe(status);
		expect(await response.text()).not.toMatch(/6200|evil/);
		expect(submitEnvelope).not.toHaveBeenCalled();
	},
);

it("does not show or log an unexpected error with the forecast", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const broken = async () => {
		throw new Error("disk is full");
	};
	const response = await postEnvelope(
		{ ...deps, submitEnvelope: broken },
		post(body),
	);
	expect(response.status).toBe(500);
	expect(await response.text()).not.toContain("disk");
	expect(log).toHaveBeenCalledOnce();
	const logged = log.mock.calls.flat().map(String).join();
	expect(logged).toContain("disk is full");
	expect(logged).not.toContain("6200");
	expect(logged).not.toContain(body.salt);
});

it("does nothing above the rate limit and says when to come back", async () => {
	submitEnvelope.mockClear();
	const checkRate = vi.fn(() => {
		throw tooMany("Too many requests", "requests.too_many");
	});
	const response = await postEnvelope(
		{ checkRate, submitEnvelope },
		post(body),
	);
	expect(response.status).toBe(429);
	expect(response.headers.get("Retry-After")).toBe("60");
	expect(checkRate).toHaveBeenCalledWith(expect.anything(), "write");
	expect(submitEnvelope).not.toHaveBeenCalled();
});
