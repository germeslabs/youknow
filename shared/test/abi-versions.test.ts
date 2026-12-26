import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/** Versions that have a file in the folder, but that its index does not export under their number. */
async function unregisteredVersions(folder: string) {
	const { youKnowMarketAbis } = await import(join(folder, "index.ts"));
	const versions = readdirSync(folder).flatMap((file) => /^you-know-market-(\d+)\.ts$/.exec(file)?.[1] ?? []);
	expect(versions).not.toEqual([]);
	const missing = [];
	for (const version of versions) {
		const abi = (await import(join(folder, `you-know-market-${version}.ts`)))[`youKnowMarketAbi${version}`];
		if (!abi || youKnowMarketAbis[version] !== abi) missing.push(version);
	}
	return missing;
}

it("exports every ABI version under its number", async () => {
	expect(await unregisteredVersions(fileURLToPath(new URL("../src/abi", import.meta.url)))).toEqual([]);
});

it("notices a version that is only in a comment, and one under a wrong number", async () => {
	const folder = mkdtempSync(join(tmpdir(), "youknow-abi-"));
	try {
		for (const version of [1, 2, 3]) {
			writeFileSync(join(folder, `you-know-market-${version}.ts`), `export const youKnowMarketAbi${version} = [];\n`);
		}
		writeFileSync(
			join(folder, "index.ts"),
			`import { youKnowMarketAbi1 } from "./you-know-market-1";
export const youKnowMarketAbis = {
	1: youKnowMarketAbi1,
	// 2: youKnowMarketAbi2,
	3: youKnowMarketAbi1,
};
`,
		);
		expect(await unregisteredVersions(folder)).toEqual(["2", "3"]);
	} finally {
		rmSync(folder, { recursive: true });
	}
});
