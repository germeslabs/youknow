// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import {
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	COMMIT_NONCE_TAG,
} from "@youknow/shared";
import { afterEach, expect, it, vi } from "vitest";
import { AgentSetup } from "#/widgets/ai-agents/agent-setup";
import { AiAgentsScreen } from "./ai-agents-screen";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function clipboard() {
	const writeText = vi.fn().mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { clipboard: { writeText } });
	return writeText;
}

it("changes the terminal command and keeps the supplied address", async () => {
	const write = clipboard();
	const address = `https://example.invalid/${"a".repeat(200)}`;
	render(<AgentSetup address={address} />);
	expect(screen.getAllByRole("radio")).toHaveLength(2);
	expect(
		screen.getByRole("radio", { name: "Claude Code", checked: true }),
	).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
	await screen.findByRole("button", { name: "Copied" });
	expect(write).toHaveBeenCalledWith(
		`claude mcp add --transport http youknow ${address}`,
	);
	fireEvent.click(screen.getByRole("radio", { name: "Codex" }));
	expect(
		screen.getByRole("radio", { name: "Codex", checked: true }),
	).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
	fireEvent.click(screen.getByRole("button", { name: "Copy address" }));
	await waitFor(() =>
		expect(screen.getAllByRole("button", { name: "Copied" })).toHaveLength(2),
	);
	expect(write.mock.calls.slice(1)).toEqual([
		[`codex mcp add youknow --url ${address}`],
		[address],
	]);
});

it("reports denied writes and lets each message be copied independently", async () => {
	const write = clipboard().mockRejectedValueOnce(new Error("Denied"));
	render(<AiAgentsScreen />);
	expect(screen.getByText(/separate wallet/)).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Copy buy message" }));
	fireEvent.click(await screen.findByRole("button", { name: "Copy failed" }));
	await screen.findByRole("button", { name: "Copied" });
	fireEvent.click(screen.getByRole("button", { name: "Copy sell message" }));
	await waitFor(() =>
		expect(screen.getAllByRole("button", { name: "Copied" })).toHaveLength(2),
	);
	expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
	for (const tool of ["prepare_buy", "prepare_commit"]) {
		const message = screen.getByText(new RegExp(tool)).textContent;
		expect(message).toContain("https://example.invalid/api/mcp");
		expect(write).toHaveBeenCalledWith(message);
	}
});

it("tells the agent the most it may pay and what to check before signing", () => {
	render(<AiAgentsScreen />);
	const buy = screen.getByText(/prepare_buy/).textContent;
	const sell = screen.getByText(/prepare_commit/).textContent;
	expect(buy).toContain("5 USDC or less");
	expect(buy).toContain(COMMIT_NONCE_TAG);
	const price = 1;
	const copies = 3;
	const deposit =
		(price * copies * Number(COLLATERAL_NUM)) / Number(COLLATERAL_DEN);
	expect(sell).toContain(`The deposit is ${deposit.toFixed(2)} USDC`);
	expect(sell).toContain("commit hash and nonce match your own calculation");
	expect(
		screen.getByText(/puts in a deposit/, { selector: "p" }).textContent,
	).toContain(deposit.toFixed(2));
	for (const message of [buy, sell]) {
		expect(message).toContain("84532");
		expect(message).toContain("0x036CbD53842c5426634e7929541eC2318f3dCF7e");
		expect(message).toContain("0x000000000000000000000000000000000000dEaD");
		expect(message).toContain("do not sign and tell me");
	}
});
