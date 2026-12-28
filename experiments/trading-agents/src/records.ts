import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hex } from "viem";
import type { Envelope } from "./checks";

export type SignedOrder = {
	orderId: string;
	signature: Hex;
	/** Unix time. After it the signature moves no money. */
	validBefore: number;
};
type Paid = { amount: string; txHash: string | null };

/**
 * Everything we know about one round. It is saved before a signature is sent: after a crash the same order is sent again,
 * which charges nothing twice, and no second one is signed.
 */
export type RoundRecord = {
	/** `chainId/market/roundId`, as the tools return it. */
	round: string;
	start: number;
	price: string;
	/** Not known for an entry that was made on another computer. */
	copies?: number;
	sale?: SignedOrder & { envelope: Envelope };
	entry?: string;
	purchase?: SignedOrder;
	isBought?: boolean;
	/** The buyer pays nothing more in this round. */
	isPurchaseOver?: boolean;
	isOpened?: boolean;
	payout?: Paid;
	refund?: Paid;
	/** Nothing more happens in this round, either because everybody is paid or because of `failure`. */
	isFinished?: boolean;
	failure?: string;
};

export type Records = ReturnType<typeof createRecords>;

/** One file for each round. They hold unrevealed forecasts and signatures, so only the owner can read them. */
export function createRecords(folder: string, log: (text: string) => void) {
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	const fileOf = (round: string) => join(folder, `${round.replaceAll("/", "-")}.json`);
	const broken = new Set<string>();
	/** A broken file must not stop the other rounds. */
	const read = (file: string): RoundRecord[] => {
		try {
			return [JSON.parse(readFileSync(file, "utf8"))];
		} catch {
			if (!broken.has(file)) log(`${file} cannot be read. Its round is left out`);
			broken.add(file);
			return [];
		}
	};
	return {
		all: () =>
			readdirSync(folder)
				.filter((name) => name.endsWith(".json"))
				.flatMap((name) => read(join(folder, name)))
				.sort((one, other) => one.start - other.start),
		/** Also true for a file that cannot be read. */
		has: (round: string) => existsSync(fileOf(round)),
		save: (record: RoundRecord) => {
			const file = fileOf(record.round);
			writeFileSync(`${file}.tmp`, JSON.stringify(record, null, "\t"), { mode: 0o600 });
			renameSync(`${file}.tmp`, file);
		},
	};
}
