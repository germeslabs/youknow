import { expect, it } from "vitest";
import { feeds } from "../src/feeds";

/**
 * Written out a second time on purpose: with a mistyped id no new round could be settled. The ids are from Pyth's list of
 * price feeds, the exponents from its contract on Base Sepolia.
 */
it("has the feeds of Pyth", () => {
	expect(feeds).toEqual([
		{ symbol: "ETH", id: "0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace", expo: -8 },
		{ symbol: "SOL", id: "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", expo: -8 },
		{ symbol: "BTC", id: "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", expo: -8 },
		{ symbol: "HYPE", id: "0x4279e31cc369bbcc2faf022b382b080e32a8e689ff20fbc530d2a603eb6cd98b", expo: -8 },
		{ symbol: "BNB", id: "0x2f95862b045670cd22bee3114c39763a4a08beeb663b145d283c31d7d1101c4f", expo: -8 },
	]);
});
