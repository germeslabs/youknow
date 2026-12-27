import { type Deployment, hashForecast, openForecastMessage } from "@youknow/shared";
import { formatUnits } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { CheckError, checkPurchase, checkSale, checkValidity, collateralOf } from "./checks";
import { type CallTool, ToolError } from "./mcp-client";
import type { Records, RoundRecord, SignedOrder } from "./records";

export type TradersDeps = {
	callTool: CallTool;
	deployment: Deployment;
	seller: PrivateKeyAccount;
	buyer: PrivateKeyAccount;
	records: Records;
	/** Price of a copy in USDC base units. */
	price: bigint;
	copies: number;
	/** Basis points that the price of an asset ends higher. */
	chooseProbability: (asset: string) => number;
	/** Unix time by our own clock: how long a signature lives is not left to the server. */
	clock: () => number;
	log: (text: string) => void;
};

type Round = { round: string; phase: string; start: number; assets: { asset: string }[] };
type Entry = { entry: string; seller: string; price: string };
type Claim = { kind: string; entry: string; state: string; amount: string | null; txHash: string | null };

/** The server takes a sale until 60 seconds before the start. */
const MIN_SECONDS_LEFT = 75;
/** After the end of a signature the worker needs a moment to see whether it was used. */
const SETTLING_SECONDS = 60;
/** A larger difference would make good signatures look too long, or old ones look dead too early. */
const MAX_CLOCK_DIFFERENCE = 25;

/**
 * Two test wallets that trade with each other through MCP. In every open round the seller puts up one forecast, and the
 * buyer buys a copy of it, opens it after the start and waits for the money. A call makes one pass and can be repeated
 * at any time.
 */
export function createTraders(deps: TradersDeps) {
	const { callTool, deployment, seller, buyer, records, log } = deps;
	const ourMarket = `${deployment.chainId}/${deployment.market}/`;
	const said = new Set<string>();
	/** For what would otherwise be repeated in every pass. */
	const logOnce = (text: string) => {
		if (!said.has(text)) log(text);
		said.add(text);
	};
	let lastWarning: string | undefined;

	return async function step(): Promise<void> {
		const { rounds, now, warning } = (await callTool("list_rounds", {})) as {
			rounds: Round[];
			now: number;
			warning?: string;
		};
		const difference = Math.round(deps.clock() - now);
		if (Math.abs(difference) > MAX_CLOCK_DIFFERENCE) {
			throw new Error(`This computer's clock differs from the blockchain by ${difference} seconds. Nothing is done until it is right`);
		}
		if (warning && !lastWarning) log(warning);
		lastWarning = warning;
		const known = new Map(records.all().map((record) => [record.round, record]));
		for (const round of rounds) {
			if (round.phase !== "open") continue;
			// Another market in the answer would mean another payee.
			if (!round.round.startsWith(ourMarket)) {
				logOnce(`${round.round} is on another market than ${ourMarket}. Is this checkout up to date?`);
				continue;
			}
			if (round.start - now < MIN_SECONDS_LEFT) {
				if (!known.has(round.round)) logOnce(`${name(round)}: skipped, too little time is left before its start`);
				continue;
			}
			if (!known.has(round.round) && records.has(round.round)) {
				logOnce(`${name(round)}: skipped, its file cannot be read, and there may be a signed order in it`);
				continue;
			}
			const record = known.get(round.round) ?? {
				round: round.round,
				start: round.start,
				price: String(deps.price),
				copies: deps.copies,
			};
			known.set(round.round, record);
			if (!record.sale && !record.entry && !record.isFinished) {
				await attempt(record, () => signSale(record, round));
			}
		}
		for (const record of known.values()) {
			if (!record.isFinished) await attempt(record, () => advance(record, now));
		}
	};

	/** One round that does not work must not stop the others. The next pass tries it again. */
	async function attempt(record: RoundRecord, run: () => Promise<void>) {
		try {
			await run();
		} catch (error) {
			if (error instanceof CheckError) {
				const reason = `the server proposed something else to sign. ${error.message}`;
				if (record.entry) endPurchase(record, reason);
				else fail(record, reason);
			} else log(`${name(record)}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	async function signSale(record: RoundRecord, round: Round) {
		const probabilities = Object.fromEntries(
			round.assets.map(({ asset }) => [asset, deps.chooseProbability(asset)]),
		);
		const price = BigInt(record.price);
		const sale = { roundId: lastPart(record.round), seller: seller.address, probabilities, price, copies: deps.copies };
		let answer: Record<string, unknown>;
		try {
			answer = await callTool("prepare_commit", {
				round: record.round,
				seller: seller.address,
				probabilities,
				price: record.price,
				copies: deps.copies,
			});
		} catch (error) {
			if (!(error instanceof ToolError) || error.code !== "envelopes.already_committed") throw error;
			return adoptEntry(record);
		}
		const { typedData, envelope } = checkSale(deployment, sale, answer);
		checkValidity(typedData, deps.clock(), record.start);
		const signature = await seller.signTypedData(typedData);
		const validBefore = Number(typedData.message.validBefore);
		record.sale = { orderId: String(answer.orderId), signature, validBefore, envelope };
		record.copies = deps.copies;
		records.save(record);
	}

	/** Our wallet has an entry that these files do not know, for example from another computer. */
	async function adoptEntry(record: RoundRecord) {
		const { entries } = (await callTool("get_round", { round: record.round })) as { entries: Entry[] };
		const ours = entries.find((entry) => isSame(entry.seller, seller.address));
		if (!ours) throw new Error("our entry is not in the list yet");
		record.entry = ours.entry;
		record.price = ours.price;
		delete record.copies;
		if (BigInt(ours.price) > deps.price) endPurchase(record, "our entry costs more than this script pays");
		records.save(record);
	}

	async function advance(record: RoundRecord, now: number) {
		if (!record.entry) {
			if (!record.sale) {
				if (record.start <= now) fail(record, "nothing was sold in time");
				return;
			}
			const paid = await submit(record, "sale", record.sale, now);
			if (!paid) return;
			record.entry = String(paid.entry);
			records.save(record);
			log(`${name(record)}: the seller put up entry ${lastPart(record.entry)}, ${paid.txHash}`);
		}
		if (!record.isBought && !record.isPurchaseOver) {
			if (!record.purchase && record.start > now) await signPurchase(record, record.entry);
			if (record.purchase) await finishPurchase(record, record.purchase, now);
		}
		if (record.start > now || (record.purchase && !record.isBought && !record.isPurchaseOver)) return;
		if (record.isBought && !record.isOpened) {
			// The money does not depend on it, so a failure here must not hide the payouts.
			await attempt(record, () => open(record, String(record.entry)));
		}
		if (!record.isFinished) await collect(record, record.entry);
	}

	async function signPurchase(record: RoundRecord, entry: string) {
		const answer = await callTool("prepare_buy", { entry, buyer: buyer.address });
		if (answer.state === "done") {
			record.isBought = true;
			records.save(record);
			return;
		}
		const typedData = checkPurchase(deployment, { buyer: buyer.address, price: BigInt(record.price) }, answer);
		checkValidity(typedData, deps.clock(), record.start);
		const signature = await buyer.signTypedData(typedData);
		const validBefore = Number(typedData.message.validBefore);
		record.purchase = { orderId: String(answer.orderId), signature, validBefore };
		records.save(record);
	}

	async function finishPurchase(record: RoundRecord, order: SignedOrder, now: number) {
		const paid = await submit(record, "purchase", order, now);
		if (!paid) return;
		record.isBought = true;
		records.save(record);
		log(`${name(record)}: the buyer bought a copy, ${paid.txHash}`);
	}

	/**
	 * Sends a signed order, or asks what became of it: a repeat charges nothing. Undefined while there is no entry or copy.
	 * A failed order is given up only when its signature has ended by our own clock. Until then it could still move money,
	 * and a second one next to it could pay twice.
	 */
	async function submit(
		record: RoundRecord,
		kind: "purchase" | "sale",
		{ orderId, signature, validBefore }: SignedOrder,
		now: number,
	) {
		let failure: string;
		try {
			const answer = await callTool(kind === "sale" ? "prepare_commit" : "prepare_buy", { orderId, signature });
			if (answer.state === "done") return answer;
			if (answer.state !== "failed") return undefined;
			failure = String(answer.reason);
		} catch (error) {
			const isRefused =
				error instanceof ToolError && error.code.startsWith("payments.") && error.code !== "payments.paused";
			if (!isRefused) throw error;
			failure = error.message;
		}
		logOnce(`${name(record)}: the ${kind} did not go through. ${failure}`);
		// The money has left the wallet without an entry or a copy. A person returns it, and nothing more is paid here.
		const isMoneyGone = /^(intercepted|returned)/.test(failure);
		if (!isMoneyGone && deps.clock() < validBefore + SETTLING_SECONDS) return undefined;
		if (isMoneyGone || record.start <= now) {
			if (kind === "sale") fail(record, failure);
			else endPurchase(record, failure);
			return undefined;
		}
		delete record[kind];
		records.save(record);
		return undefined;
	}

	/** The seller still gets the collateral back, so the round goes on. */
	function endPurchase(record: RoundRecord, reason: string) {
		record.isPurchaseOver = true;
		records.save(record);
		log(`${name(record)}: nothing is bought here. ${reason}`);
	}

	async function open(record: RoundRecord, entry: string) {
		const first = await callTool("get_forecast", { entry, buyer: buyer.address });
		if (first.state !== "sign") return;
		const expiresAt = Number(first.expiresAt);
		// From the entry: its market can be an old one by now.
		const [chain, market] = entry.split("/") as [string, `0x${string}`];
		const chainId = Number(chain);
		const message = openForecastMessage({ chainId, market, entryId: lastPart(entry), buyer: buyer.address, expiresAt });
		const signature = await buyer.signMessage({ message });
		const answer = await callTool("get_forecast", { entry, buyer: buyer.address, expiresAt, signature });
		if (answer.state !== "open") return;
		const proof = answer.proof as { probs: number[]; salt: `0x${string}`; commitHash: string };
		const hash = hashForecast({ ...proof, roundId: lastPart(record.round), seller: seller.address });
		const expected = record.sale?.envelope.commitHash ?? proof.commitHash;
		if (hash !== expected) throw new Error("the opened forecast is not the one that was sold");
		record.isOpened = true;
		records.save(record);
		// Without the sale in our files there is only the hash from the same answer to compare with.
		const result = record.sale ? "it is the one that was sold" : "it matches its hash";
		log(`${name(record)}: the buyer opened the forecast, and ${result}`);
	}

	async function collect(record: RoundRecord, entry: string) {
		record.payout ??= await findPaid(seller.address, "payout", entry);
		if (record.isBought) record.refund ??= await findPaid(buyer.address, "refund", entry);
		if (!record.payout || (record.isBought && !record.refund)) return;
		record.isFinished = true;
		records.save(record);
		// The collateral of an entry from another computer is not known here.
		const locked = record.copies && collateralOf(BigInt(record.price), record.copies);
		const forSeller = locked ? ` (${signed(BigInt(record.payout.amount) - locked)})` : "";
		log(`${name(record)}: finished. The seller got ${usdc(record.payout.amount)} USDC back${forSeller}`);
		if (!record.refund) return;
		const forBuyer = BigInt(record.refund.amount) - BigInt(record.price);
		log(`${name(record)}: the buyer got ${usdc(record.refund.amount)} USDC back (${signed(forBuyer)})`);
	}

	async function findPaid(address: string, kind: string, entry: string) {
		const { claims } = (await callTool("prepare_claim", { address })) as { claims: Claim[] };
		const claim = claims.find((one) => one.kind === kind && isSame(one.entry, entry));
		// Nobody has to send a claim of zero.
		if (claim?.state === "ready" && claim.amount === "0") return { amount: "0", txHash: null };
		// Right after a payment the amount is missing for some seconds.
		if (claim?.state !== "paid" || claim.amount === null) return undefined;
		return { amount: claim.amount, txHash: claim.txHash };
	}

	function fail(record: RoundRecord, failure: string) {
		record.failure = failure;
		record.isFinished = true;
		records.save(record);
		log(`${name(record)}: ${failure}`);
	}
}

const lastPart = (reference: string) => BigInt(reference.split("/")[2] ?? 0);
const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
const name = ({ round }: { round: string }) => `round ${lastPart(round)}`;
const usdc = (amount: string | bigint) => formatUnits(BigInt(amount), 6);
const signed = (amount: bigint) => `${amount < 0n ? "" : "+"}${usdc(amount)}`;
