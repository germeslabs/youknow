import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as rules from "../src/market-rules";

const source = ["YouKnowMarket.sol", "libraries/ForecastScore.sol"]
	.map((file) => readFileSync(new URL(`../../contracts/src/${file}`, import.meta.url), "utf8"))
	.join("\n");

/** Reads `NAME = 2_000;` or `NAME = -16e9;` from the contract. */
function solidityConstant(name: string): bigint {
	const match = source.match(new RegExp(`constant ${name} = (-?)([\\d_]+)(?:e(\\d+))?;`));
	if (!match) throw new Error(`${name} is not in the contract`);
	const value = BigInt(match[2]?.replaceAll("_", "") ?? "") * 10n ** BigInt(match[3] ?? 0);
	return match[1] ? -value : value;
}

it.each([
	["MIN_PROBABILITY", rules.MIN_PROBABILITY],
	["MAX_PROBABILITY", rules.MAX_PROBABILITY],
	["COLLATERAL_NUM", rules.COLLATERAL_NUM],
	["COLLATERAL_DEN", rules.COLLATERAL_DEN],
	["PRICE_STEP", rules.PRICE_STEP],
	["MAX_ASSETS", rules.MAX_ASSETS],
	["SCALE", rules.SCORE_SCALE],
	["UNREVEALED_SCORE", rules.UNREVEALED_SCORE],
])("%s is the same as in the contract", (name, value) => {
	expect(BigInt(value)).toBe(solidityConstant(name));
});

it.each([
	[5000, 0n, 0n],
	[5500, 2_710_000_000n, -2_890_000_000n],
	[6000, 4_240_000_000n, -4_960_000_000n],
	[7000, 6_760_000_000n, -9_640_000_000n],
	[8000, 8_560_000_000n, -15_040_000_000n],
	[9500, 8_560_000_000n, -15_040_000_000n],
])("scores %i like the table in contract.md", (probability, right, wrong) => {
	expect(rules.assetScore(probability, true)).toBe(right);
	expect(rules.assetScore(probability, false)).toBe(wrong);
	expect(rules.assetScore(10_000 - probability, false)).toBe(right);
});
