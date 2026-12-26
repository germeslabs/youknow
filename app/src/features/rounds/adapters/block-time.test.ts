import { HttpRequestError } from "viem";
import { expect, it, vi } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import { createBlockTime } from "./block-time";

it("asks the node once in two seconds and does not keep a failure", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	let time = 0;
	let isDown = true;
	const getBlock = vi.fn(async () => {
		if (isDown) throw new HttpRequestError({ url: "http://localhost" });
		return { timestamp: BigInt(time) };
	});
	const loadNow = createBlockTime(
		{ getBlock } as unknown as Pick<ChainClient, "getBlock">,
		{ now: () => new Date(time) },
	);
	await expect(loadNow()).rejects.toMatchObject({ code: "chain.unavailable" });
	isDown = false;
	expect(await loadNow()).toBe(0n);
	time = 1999;
	expect(await loadNow()).toBe(0n);
	expect(getBlock).toHaveBeenCalledTimes(2);
	time = 2000;
	expect(await loadNow()).toBe(2000n);
});
