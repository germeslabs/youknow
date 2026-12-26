import { verifyMessage } from "viem";
import { expect, it } from "vitest";
import { openForecastMessage } from "../src/open-message";

it("builds the text of the reference signature", async () => {
	const buyer = "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf";
	const message = openForecastMessage({
		chainId: 84532,
		market: "0x2222222222222222222222222222222222222222",
		entryId: 1n,
		buyer,
		expiresAt: 1798268700,
	});
	// Signed with the private key 1, which everybody knows.
	const signature =
		"0xab8a45ca5e4eed2f2cf6934f250e93d6ec5c689a99b13f8dd52d5bdd63241b7e4fd6b287ac8cfd82199fff451f547a3c8a9a4b9cbd87c44c0cfba1f295394aea1b";
	expect(await verifyMessage({ address: buyer, message, signature })).toBe(true);
});
