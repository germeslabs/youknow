import {
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	COMMIT_NONCE_TAG,
	commitNonce,
	type Deployment,
	hashForecast,
} from "@youknow/shared";
import type { Hex } from "viem";

export type Envelope = { probs: number[]; salt: Hex; commitHash: Hex };

const transferTypes = {
	TransferWithAuthorization: [
		{ name: "from", type: "address" },
		{ name: "to", type: "address" },
		{ name: "value", type: "uint256" },
		{ name: "validAfter", type: "uint256" },
		{ name: "validBefore", type: "uint256" },
		{ name: "nonce", type: "bytes32" },
	],
} as const;

/** The server asks for 300 seconds. The rest is for a clock that is a little behind. */
const MAX_SIGNATURE_SECONDS = 330n;

/** What the server proposes to sign. Only these fields are taken from it, and only after the checks below. */
type Proposal = { typedData?: { message?: Record<string, unknown> } };

/** The answer differs from what we asked for. Nothing was signed. */
export class CheckError extends Error {}

/**
 * The checks of docs/specs/mcp.md, section 4. The result is built from our own values and not copied from the server, so
 * a wrong token, network, payee or amount cannot get into a signature.
 */
export function checkSale(
	deployment: Deployment,
	sale: { roundId: bigint; seller: Hex; probabilities: Record<string, number>; price: bigint; copies: number },
	answer: Proposal & { assets?: unknown; envelope?: unknown },
) {
	const envelope = answer.envelope as Partial<Envelope> | undefined;
	const assets = answer.assets as string[] | undefined;
	if (!envelope?.probs || !envelope.salt || !envelope.commitHash || !assets) {
		throw new CheckError("The answer has no envelope");
	}
	const { probs, salt, commitHash } = envelope as Envelope;
	const isOurs =
		assets.length === Object.keys(sale.probabilities).length &&
		new Set(assets).size === assets.length &&
		probs.length === assets.length &&
		assets.every((asset, index) => probs[index] === sale.probabilities[asset]);
	if (!isOurs) throw new CheckError("The envelope has another forecast");
	const { roundId, seller, price } = sale;
	if (hashForecast({ roundId, seller, probs, salt }) !== commitHash) {
		throw new CheckError("The hash does not belong to the forecast");
	}
	const collateral = collateralOf(price, sale.copies);
	const { chainId, market } = deployment;
	const nonce = commitNonce({ chainId, market, roundId, commitHash, price, collateral });
	const message = readMessage(answer);
	if (message.nonce !== nonce) throw new CheckError("The nonce does not belong to this sale");
	return {
		envelope: { probs, salt, commitHash },
		typedData: buildTransfer(deployment, { from: seller, value: collateral, nonce }, message),
	};
}

export function checkPurchase(
	deployment: Deployment,
	{ buyer, price }: { buyer: Hex; price: bigint },
	answer: Proposal,
) {
	const message = readMessage(answer);
	const nonce = String(message.nonce).toLowerCase() as Hex;
	if (!/^0x[0-9a-f]{64}$/.test(nonce) || nonce.startsWith(COMMIT_NONCE_TAG)) {
		throw new CheckError("The nonce is not one of a purchase");
	}
	return buildTransfer(deployment, { from: buyer, value: price, nonce }, message);
}

/** A signature that ends late could be kept and used after we have given the order up. */
export function checkValidity(
	{ message }: { message: { validAfter: bigint; validBefore: bigint } },
	now: number,
	start: number,
): void {
	const isShort = message.validBefore <= BigInt(now) + MAX_SIGNATURE_SECONDS && message.validBefore <= BigInt(start);
	if (!isShort) throw new CheckError("The signature would be valid for too long");
}

export const collateralOf = (price: bigint, copies: number) =>
	(price * BigInt(copies) * COLLATERAL_NUM) / COLLATERAL_DEN;

function readMessage(answer: Proposal): Record<string, unknown> {
	const message = answer.typedData?.message;
	if (!message) throw new CheckError("The answer has nothing to sign");
	return message;
}

function buildTransfer(
	{ chainId, market, usdc }: Deployment,
	{ from, value, nonce }: { from: Hex; value: bigint; nonce: Hex },
	proposed: Record<string, unknown>,
) {
	const isExpected =
		String(proposed.from).toLowerCase() === from.toLowerCase() &&
		String(proposed.to).toLowerCase() === market &&
		String(proposed.value) === String(value);
	if (!isExpected) throw new CheckError("The payment has another payer, payee or amount");
	return {
		domain: { name: "USDC", version: "2", chainId, verifyingContract: usdc },
		types: transferTypes,
		primaryType: "TransferWithAuthorization",
		message: {
			from,
			to: market,
			value,
			validAfter: BigInt(String(proposed.validAfter)),
			validBefore: BigInt(String(proposed.validBefore)),
			nonce,
		},
	} as const;
}
