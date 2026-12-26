// Writes the ABI of the market from the compiled contracts into src/abi/. Run `forge build` in contracts/ first.
// When the interface changes after a deployment, raise NEWEST and add the new file to src/abi/index.ts.
import { readFileSync, writeFileSync } from "node:fs";

const NEWEST = 1;
const artifact = new URL("../../contracts/out/IYouKnowMarket.sol/IYouKnowMarket.json", import.meta.url);
const target = new URL(`../src/abi/you-know-market-${NEWEST}.ts`, import.meta.url);

const { abi } = JSON.parse(readFileSync(artifact, "utf8"));
const items = abi.map((item) => `\t${JSON.stringify(item)},\n`).join("");
writeFileSync(
	target,
	`// Generated from contracts/ by \`pnpm --filter @youknow/shared abi\`. Do not edit.\nexport const youKnowMarketAbi${NEWEST} = [\n${items}] as const;\n`,
);
