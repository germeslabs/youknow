import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, normalize, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const srcRoot = fileURLToPath(new URL(".", import.meta.url));

/** What each layer may import, besides itself. This table is the architecture; see AGENTS.md. */
const allowedImports: Record<string, string[]> = {
	app: ["composition", "screens", "widgets", "feature/api", "shared"],
	composition: [
		"feature/domain",
		"feature/ports",
		"feature/usecases",
		"feature/adapters",
		"platform",
		"core",
	],
	screens: ["widgets", "feature/index", "shared"],
	widgets: ["feature/index", "shared"],
	"feature/index": ["feature/components", "feature/domain"],
	"feature/components": ["feature/domain", "core", "shared"],
	"feature/api": ["feature/usecases", "feature/domain", "platform", "core"],
	"feature/adapters": ["feature/ports", "feature/domain", "platform", "core"],
	"feature/usecases": ["feature/ports", "feature/domain", "core"],
	"feature/ports": ["feature/domain", "core"],
	"feature/domain": ["core"],
	platform: ["core"],
	core: [],
	shared: [],
};

/** The one package business code may import: hashes, round phases and metrics shared with the contracts and worker. */
const pureLayerPackages = ["@youknow/shared"];
/** Business code: no other npm packages, Node built-ins, clock or randomness. */
const pureLayers = [
	"feature/domain",
	"feature/ports",
	"feature/usecases",
	"core",
];
/** Interface code, which has more approvers in `.github/CODEOWNERS` than the server code. */
const interfaceLayers = [
	"screens",
	"widgets",
	"shared",
	"feature/components",
	"feature/index",
];
/** Files of the `app` layer with the same approvers. */
const interfaceAppFiles = /^app\/(ui-kit\/.*|(layout|error|not-found)\.tsx)$/;
const serverPackages =
	/^(server-only|next\/(server|headers|cache)|@youknow\/shared\/db|mcp-handler|@modelcontextprotocol\/.*)$/;
/** Where slices are allowed to meet. */
const slicesMeetIn = ["composition", "screens", "widgets", "app"];

type Module = { path: string; layer: string; feature?: string };

function describeModule(path: string): Module {
	const [top = "", feature, folder = ""] = path.split("/");
	if (top !== "features") return { path, layer: top };
	const isIndex = /^index(\.ts)?$/.test(folder) || folder === "";
	return { path, layer: `feature/${isIndex ? "index" : folder}`, feature };
}

/** Resolves a specifier to a path under `src`, or `undefined` for a package. */
function resolveImport(from: string, specifier: string): string | undefined {
	if (specifier.startsWith("#/")) {
		return normalize(specifier.slice(2)).split(sep).join("/");
	}
	if (specifier.startsWith("@/")) {
		return normalize(`shared/${specifier.slice(2)}`)
			.split(sep)
			.join("/");
	}
	if (specifier.startsWith(".")) {
		return normalize(join(dirname(from), specifier))
			.split(sep)
			.join("/");
	}
	return undefined;
}

const files = readdirSync(srcRoot, { recursive: true, withFileTypes: true })
	.filter(
		(entry) => entry.isFile() && /(?<!\.test)\.[cm]?[jt]sx?$/.test(entry.name),
	)
	.map((entry) => {
		const file = join(entry.parentPath, entry.name);
		const source = readFileSync(file, "utf8");
		return {
			...describeModule(relative(srcRoot, file).split(sep).join("/")),
			source,
			imports: [
				...source.matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"']+)["']/g),
			].map((match) => match[1] ?? ""),
		};
	});

it("only has known layers", () => {
	const unknown = files.filter((file) => !(file.layer in allowedImports));
	expect(unknown.map((file) => file.path)).toEqual([]);
});

it("imports only in the allowed direction", () => {
	const violations = files.flatMap((file) =>
		file.imports.flatMap((specifier) => {
			const path = resolveImport(file.path, specifier);
			if (path === undefined) {
				return pureLayers.includes(file.layer) &&
					!pureLayerPackages.includes(specifier)
					? [`${file.path} imports package ${specifier}`]
					: [];
			}
			const target = describeModule(path);
			const isAllowed =
				target.layer === file.layer ||
				allowedImports[file.layer]?.includes(target.layer);
			const crossesSlices =
				target.feature !== undefined &&
				target.feature !== file.feature &&
				!slicesMeetIn.includes(file.layer);
			return isAllowed && !crossesSlices
				? []
				: [`${file.path} imports ${specifier}`];
		}),
	);
	expect(violations).toEqual([]);
});

it("keeps classes, env access, time and randomness where they belong", () => {
	const violations = files.flatMap(({ path, layer, source }) => [
		...(/^\s*(export\s+)?(default\s+)?(abstract\s+)?class\s/m.test(source)
			? [`${path} declares a class`]
			: []),
		...(/process\.env/.test(source) && !path.startsWith("platform/config/")
			? [`${path} reads process.env`]
			: []),
		...(pureLayers.includes(layer) &&
		/new Date\(\)|Date\.now\(|Math\.random\(/.test(source)
			? [`${path} reads time or randomness directly`]
			: []),
	]);
	expect(violations).toEqual([]);
});

it("keeps server code out of the interface", () => {
	const violations = files
		.filter(
			({ path, layer }) =>
				interfaceLayers.includes(layer) || interfaceAppFiles.test(path),
		)
		.flatMap(({ path, source, imports }) => [
			...(/["']use server["']/.test(source)
				? [`${path} declares a server action`]
				: []),
			...imports
				.filter((specifier) => {
					const target = resolveImport(path, specifier);
					return target === undefined
						? isBuiltin(specifier) || serverPackages.test(specifier)
						: /^(composition|platform|app\/api|features\/[^/]+\/api)(\/|$)/.test(
								target,
							);
				})
				.map((specifier) => `${path} imports ${specifier}`),
		]);
	expect(violations).toEqual([]);
});

it("publishes no links to other files", () => {
	const publicRoot = join(srcRoot, "../public");
	const links = readdirSync(publicRoot, {
		recursive: true,
		withFileTypes: true,
	})
		.filter((entry) => entry.isSymbolicLink())
		.map((entry) => {
			const file = join(entry.parentPath, entry.name);
			return `${relative(publicRoot, file)} -> ${readlinkSync(file)}`;
		})
		.sort();
	expect(links).toEqual([
		"journey.html -> ../../docs/design/journey.html",
		"prototype.html -> ../../docs/design/prototype.html",
	]);
});
