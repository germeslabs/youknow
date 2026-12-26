import { encodeAbiParameters, encodeErrorResult, parseAbi } from "viem";
import { expect, it, vi } from "vitest";
import { askChain, createChainClient } from "./client";

const abi = parseAbi([
	"function maxCopies(uint256) view returns (uint256)",
	"error UnknownEntry()",
	"error Paused()",
]);
const URL = "http://node.example/secret-path";

/** What our code gets when the node answers with this JSON-RPC error. */
async function ask(error?: { code: number; message: string; data?: string }) {
	vi.stubGlobal("fetch", async () =>
		Response.json({
			jsonrpc: "2.0",
			id: 1,
			...(error
				? { error }
				: { result: encodeAbiParameters([{ type: "uint256" }], [3n]) }),
		}),
	);
	const client = createChainClient(URL);
	return askChain(() =>
		client.readContract({
			address: `0x${"a".repeat(40)}`,
			abi,
			functionName: "maxCopies",
			args: [1n],
		}),
	).finally(() => vi.unstubAllGlobals());
}
const revert = (errorName: "UnknownEntry" | "Paused") =>
	encodeErrorResult({ abi, errorName });

it("passes the answer on", async () => {
	expect(await ask()).toBe(3n);
});

it.each([
	["an internal error", { code: -32603, message: "internal error" }],
	["a server error", { code: -32000, message: "header not found" }],
])("treats %s of the node as a reason to repeat", async (_, error) => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	await expect(ask(error)).rejects.toMatchObject({
		kind: "unavailable",
		code: "chain.unavailable",
	});
	expect(log.mock.calls.flat().join()).not.toContain("secret-path");
	log.mockRestore();
});

it.each([3, -32603])(
	"keeps a refusal of the contract with code %s as an error of ours, without the address of the node",
	async (code) => {
		const error = await ask({
			code,
			message: "execution reverted",
			data: revert("Paused"),
		}).catch((caught) => caught);
		expect(error).toBeInstanceOf(Error);
		expect(error).not.toHaveProperty("kind");
		expect(error.message).toContain("maxCopies");
		expect(`${error.stack} ${error.cause}`).not.toContain("secret-path");
	},
);

it("asks to repeat when the contract does not know an entry that was already seen", async () => {
	const data = revert("UnknownEntry");
	await expect(
		ask({ code: 3, message: "execution reverted", data }),
	).rejects.toMatchObject({ kind: "unavailable", code: "chain.behind" });
});
