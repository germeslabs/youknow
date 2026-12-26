// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import {
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	COMMIT_NONCE_TAG,
} from "@youknow/shared";
import { afterEach, expect, it, vi } from "vitest";
import { AiAgentsScreen } from "./ai-agents-screen";

const mcp = "https://example.invalid/api/mcp";
const wallet = "0x9b213f6c81d2a94b7e05c8f1d36a2b9e4c7077e0";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function clipboard() {
	const writeText = vi.fn().mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { clipboard: { writeText } });
	return writeText;
}
function click(name: string | RegExp) {
	fireEvent.click(screen.getByRole("button", { name }));
}
function add(address: string) {
	fireEvent.change(screen.getByRole("textbox"), { target: { value: address } });
	click(/^Add /);
}

it("offers six agents, says which are tested and copies the text of each", async () => {
	const write = clipboard();
	render(<AiAgentsScreen />);
	expect(screen.getAllByRole("radio")).toHaveLength(6);
	const texts = {
		"Claude Code": ["Tested", `claude mcp add --transport http youknow ${mcp}`],
		Codex: ["Tested", `codex mcp add youknow --url ${mcp}`],
		Cursor: [
			"Not tested yet",
			`{ "mcpServers": { "youknow": { "url": "${mcp}" } } }`,
		],
		Claude: ["Not tested yet", mcp],
		ChatGPT: ["Not tested yet", mcp],
		"Another agent": ["Not tested yet", mcp],
	};
	for (const [name, [tested, text]] of Object.entries(texts)) {
		const option = screen.getByRole("radio", { name });
		fireEvent.click(option);
		const hint = option.getAttribute("aria-describedby") ?? "";
		expect(document.getElementById(hint)?.textContent).toBe(tested);
		click("Copy");
		await screen.findByRole("button", { name: "Copied" });
		expect(write).toHaveBeenLastCalledWith(text);
	}
});

it("refuses what is not a wallet address and keeps the focus in the field", () => {
	render(<AiAgentsScreen />);
	const field = screen.getByRole("textbox", {
		name: "Wallet address of Claude Code",
	});
	for (const wrong of ["", "0x123", `${wallet}0`, wallet.replace("9", "g")]) {
		add(wrong);
		expect(screen.getByRole("alert").textContent).toBe(
			"This is not a wallet address. It starts with 0x and has 42 characters.",
		);
		expect(field.getAttribute("aria-invalid")).toBe("true");
		expect(document.activeElement).toBe(field);
	}
	fireEvent.change(field, { target: { value: "0x" } });
	expect(screen.queryByRole("alert")).toBeNull();
});

it("follows the wallet, waits after the copy and shows the first deal", async () => {
	const write = clipboard();
	render(<AiAgentsScreen />);
	add(`  ${wallet} `);
	const title = screen.getByRole("heading", { name: "Claude Code is added" });
	expect(document.activeElement).toBe(title);
	expect(screen.getByText(wallet)).toBeTruthy();
	expect(
		screen.getByRole("heading", { name: "Then you see it here" }),
	).toBeTruthy();

	click("Copy this message");
	await screen.findByRole("heading", { name: "Waiting for its first deal" });
	expect(write).toHaveBeenCalledOnce();
	expect(screen.getByText(/We only look at its wallet/)).toBeTruthy();

	click(/the wallet makes a deal/);
	expect(
		screen.getByRole("heading", { name: "What it is doing" }),
	).toBeTruthy();
	expect(screen.getByText("Bought for 1.00")).toBeTruthy();
	expect(screen.getByRole("button", { name: "All its deals" })).toBeTruthy();

	click("Set up an agent");
	const option = screen.getByRole("radio", { name: "Claude Code" });
	const hint = option.getAttribute("aria-describedby") ?? "";
	expect(document.getElementById(hint)?.textContent).toBe("Added");
	click("Send it a message");
	expect(
		screen.getByRole("heading", { name: "Claude Code is added" }),
	).toBeTruthy();
});

it("does not wait for a deal when the copy was denied", async () => {
	clipboard().mockRejectedValueOnce(new Error("Denied"));
	render(<AiAgentsScreen />);
	add(wallet);
	click("Copy this message");
	await screen.findByRole("button", { name: "Copy failed" });
	expect(
		screen.getByRole("heading", { name: "Then you see it here" }),
	).toBeTruthy();
});

it("tells the agent the most it may pay and what to check before signing", async () => {
	const write = clipboard();
	render(<AiAgentsScreen />);
	add(wallet);
	const tasks = within(screen.getByRole("group", { name: "Task" }));
	click("Copy this message");
	await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
	fireEvent.click(tasks.getByRole("radio", { name: "Sell a forecast" }));
	expect(screen.getByText(/seals a forecast/)).toBeTruthy();
	click("Copy this message");
	await waitFor(() => expect(write).toHaveBeenCalledTimes(2));

	const [buy, sell] = write.mock.calls.map(([text]) => String(text));
	expect(buy).toMatch(/^Look at the next round on youknow/);
	expect(buy).toContain("prepare_buy, and only if it costs 5 USDC or less");
	expect(buy).toContain(COMMIT_NONCE_TAG);
	const deposit = (3 * Number(COLLATERAL_NUM)) / Number(COLLATERAL_DEN);
	expect(sell).toMatch(/^Make a forecast for the next round on youknow/);
	expect(sell).toContain("prepare_commit");
	expect(sell).toContain(`The deposit is ${deposit.toFixed(2)} USDC`);
	expect(sell).toContain("commit hash and nonce match your own calculation");
	for (const message of [buy, sell]) {
		expect(message).toContain(mcp);
		expect(message).toContain("84532");
		expect(message).toContain("0x036CbD53842c5426634e7929541eC2318f3dCF7e");
		expect(message).toContain("0x000000000000000000000000000000000000dEaD");
		expect(message).toContain("do not sign and tell me");
	}
});
