// Keeps src/abi/ equal to the compiled contracts. Run `forge build` in contracts/ first.
//   node abi.mjs           writes the newest version
//   node abi.mjs --check   fails if a file is missing or out of date, or if a deployed version has changed since main
// When the interface changes after a deployment, raise NEWEST and add the new file to src/abi/index.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mergeAbis } from "./merge-abis.mjs";

const NEWEST = 1;
/** In the interface, but not in the contract yet. Remove a name when the contract gets it. */
const NOT_BUILT_YET = [
	"accounted",
	"buyForecastWithAuthorization",
	"commitForecastWithAuthorization",
	"returnIntercepted",
];

const DEPLOYMENTS = "shared/src/deployments.json";
const repository = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, repository), "utf8");
const compiled = (name) => JSON.parse(read(`contracts/out/${name}.sol/${name}.json`)).abi;
const pathOf = (version) => `shared/src/abi/you-know-market-${version}.ts`;
const deployedVersions = (json) => new Set(JSON.parse(json).deployments.map(({ abi }) => abi));

const abi = mergeAbis(compiled("IYouKnowMarket"), compiled("YouKnowMarket"), NOT_BUILT_YET);
const content = [
	"// Generated from contracts/ by `pnpm --filter @youknow/shared abi`. Do not edit.",
	`export const youKnowMarketAbi${NEWEST} = [`,
	...abi.map((item) => `\t${JSON.stringify(item)},`),
	"] as const;\n",
].join("\n");
const file = new URL(pathOf(NEWEST), repository);
const isCurrent = existsSync(file) && readFileSync(file, "utf8") === content;

if (!isCurrent && deployedVersions(read(DEPLOYMENTS)).has(NEWEST)) {
	fail(`The contract has changed, but ABI version ${NEWEST} is deployed. Raise NEWEST in shared/scripts/abi.mjs`);
}
if (process.argv.includes("--check")) {
	if (!isCurrent) fail(`${pathOf(NEWEST)} is out of date. Run: pnpm --filter @youknow/shared abi`);
	for (const version of deployedVersions(onMain(DEPLOYMENTS) ?? '{"deployments":[]}')) {
		if (onMain(pathOf(version)) !== read(pathOf(version))) fail(`ABI version ${version} is deployed and must not change`);
	}
} else {
	writeFileSync(file, content);
}

/** The file on the main branch, or nothing if it is not there yet. Fails when the branch itself is missing. */
function onMain(path) {
	const git = (...args) => execFileSync("git", args, { cwd: fileURLToPath(repository), encoding: "utf8" });
	const exists = git("ls-tree", "--name-only", "origin/main", "--", path) !== "";
	return exists ? git("show", `origin/main:${path}`) : undefined;
}

function fail(message) {
	console.error(message);
	process.exit(1);
}
