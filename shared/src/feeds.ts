export type Feed = {
	id: `0x${string}`;
	symbol: string;
	/** A price from the oracle is `price * 10 ** expo` dollars. Contract events carry prices without it. */
	expo: number;
};

/** The Pyth feeds of our rounds. Ids are in lowercase, as in the database. */
export const feeds: readonly Feed[] = [
	{ id: "0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace", symbol: "ETH", expo: -8 },
	{ id: "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", symbol: "SOL", expo: -8 },
	{ id: "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", symbol: "BTC", expo: -8 },
	{ id: "0x4279e31cc369bbcc2faf022b382b080e32a8e689ff20fbc530d2a603eb6cd98b", symbol: "HYPE", expo: -8 },
	{ id: "0x2f95862b045670cd22bee3114c39763a4a08beeb663b145d283c31d7d1101c4f", symbol: "BNB", expo: -8 },
];

/** Undefined for a feed that is not in the list: show its id, do not guess a name or a price. */
export function findFeed(id: string): Feed | undefined {
	return feeds.find((feed) => feed.id === id.toLowerCase());
}
