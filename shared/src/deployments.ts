import { type AbiVersion, youKnowMarketAbis } from "./abi";
import file from "./deployments.json";

/** One deployed `YouKnowMarket`. Addresses are in lowercase, as in the database. */
export type Deployment = {
	chainId: number;
	market: `0x${string}`;
	/** Events and calls of this market are encoded with this version. */
	abi: AbiVersion;
	/** The block of the deployment: events are read from here. */
	deployBlock: number;
	usdc: `0x${string}`;
	priceSource: `0x${string}`;
};

export type Deployments = {
	/** New rounds are opened here. Not set before the first deployment. */
	current: Deployment | undefined;
	/** Every deployment, also the old ones whose rounds may still be open. */
	all: Deployment[];
};

/** Fails on any mistake: a wrong address here would make the worker watch an empty place. */
export function parseDeployments(value: unknown): Deployments {
	if (!isRecord(value) || !Array.isArray(value.deployments)) throw new Error("deployments.json: no list");
	const all = value.deployments.map((item, index) => parseDeployment(item, `deployments.json: item ${index}`));
	if (new Set(all.map((deployment) => deployment.market)).size !== all.length) {
		throw new Error("deployments.json: the same market is listed twice");
	}
	if (value.current === null) {
		if (all.length > 0) throw new Error("deployments.json: current is not set");
		return { current: undefined, all };
	}
	const address = parseAddress(value.current, "deployments.json: current");
	const current = all.find((deployment) => deployment.market === address);
	if (!current) throw new Error("deployments.json: current is not in the list");
	return { current, all };
}

export const deployments: Deployments = parseDeployments(file);

function parseDeployment(item: unknown, where: string): Deployment {
	if (!isRecord(item)) throw new Error(`${where} is not an object`);
	return {
		chainId: parseWholeNumber(item.chainId, `${where}, chainId`),
		market: parseAddress(item.market, `${where}, market`),
		abi: parseAbiVersion(item.abi, `${where}, abi`),
		deployBlock: parseWholeNumber(item.deployBlock, `${where}, deployBlock`),
		usdc: parseAddress(item.usdc, `${where}, usdc`),
		priceSource: parseAddress(item.priceSource, `${where}, priceSource`),
	};
}

function parseAddress(value: unknown, where: string): `0x${string}` {
	if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value)) throw new Error(`${where} is not an address`);
	return value.toLowerCase() as `0x${string}`;
}

function parseAbiVersion(value: unknown, where: string): AbiVersion {
	if (typeof value !== "number" || !Object.hasOwn(youKnowMarketAbis, value)) {
		throw new Error(`${where} is not a version from src/abi/`);
	}
	return value as AbiVersion;
}

function parseWholeNumber(value: unknown, where: string): number {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
		throw new Error(`${where} is not a positive whole number`);
	}
	return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
