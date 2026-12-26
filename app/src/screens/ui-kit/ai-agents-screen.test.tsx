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

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function clipboard() {
	const writeText = vi.fn().mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { clipboard: { writeText } });
	return writeText;
}
/** Opens the window with one of the buttons of the page. The pictures below them have the same words. */
function open(name: string) {
	render(<AiAgentsScreen />);
	const [trigger] = screen.getAllByRole("button", { name });
	if (!trigger) throw new Error(`No button ${name}`);
	fireEvent.click(trigger);
}
const dialog = () => within(screen.getByRole("dialog"));
function click(name: string) {
	fireEvent.click(dialog().getByRole("button", { name }));
}

it("offers six agents, says which are tested and copies the text of each", async () => {
	const write = clipboard();
	open("Connect an agent");
	expect(dialog().getAllByRole("radio")).toHaveLength(6);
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
		const option = dialog().getByRole("radio", { name });
		fireEvent.click(option);
		const hint = option.getAttribute("aria-describedby") ?? "";
		expect(document.getElementById(hint)?.textContent).toBe(tested);
		click("Copy");
		await dialog().findByRole("button", { name: "Copied" });
		expect(write).toHaveBeenLastCalledWith(text);
	}
});

it("goes through three steps and back, and asks for nothing", () => {
	open("Connect an agent");
	const at = (step: string, title: string) => {
		expect(dialog().getByText(step)).toBeTruthy();
		return dialog().getByRole("heading", { name: title });
	};
	at("1 of 3", "Give it our address");
	expect(dialog().queryByRole("button", { name: "Back" })).toBeNull();
	fireEvent.click(dialog().getByRole("radio", { name: "Codex" }));
	click("Next");
	expect(document.activeElement).toBe(
		at("2 of 3", "It pays from its own wallet"),
	);
	expect(dialog().getAllByRole("listitem")).toHaveLength(3);
	click("Next");
	expect(document.activeElement).toBe(at("3 of 3", "Give it a task"));
	expect(dialog().queryByRole("textbox")).toBeNull();
	click("Back");
	click("Back");
	expect(dialog().getByRole("radio", { name: "Codex" })).toHaveProperty(
		"checked",
		true,
	);
	click("Next");
	click("Next");
	click("Done");
	expect(screen.queryByRole("dialog")).toBeNull();
});

it("tells the agent the most it may pay and what to check before signing", async () => {
	const write = clipboard();
	open("Let it sell its own forecast");
	const task = (name: string) => dialog().getByRole("radio", { name });
	expect(task("Sell a forecast")).toHaveProperty("checked", true);
	expect(dialog().getByText(/seals a forecast/)).toBeTruthy();
	click("Copy this message");
	await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
	fireEvent.click(task("Buy a forecast"));
	click("Copy this message");
	await waitFor(() => expect(write).toHaveBeenCalledTimes(2));

	const [sell, buy] = write.mock.calls.map(([text]) => String(text));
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

it("keeps the chosen forecast in the message for those who connect an agent first", async () => {
	const write = clipboard();
	open("Let my agent buy it");
	expect(
		screen.getByRole("dialog", { name: "Ask your agent to buy it" }),
	).toBeTruthy();
	click("Copy this message");
	await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
	click("No agent yet? Connect one");
	expect(document.activeElement).toBe(
		dialog().getByRole("heading", { name: "Give it our address" }),
	);
	click("Next");
	click("Next");
	click("Copy this message");
	await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
	const [first, second] = write.mock.calls.map(([text]) => String(text));
	expect(first).toMatch(/^Buy the forecast of Meridian for 14:00 to 14:55/);
	expect(first).toContain(
		"The entry is 84532/0x000000000000000000000000000000000000dEaD/12.",
	);
	expect(first).toContain("only if it costs 5.00 USDC or less");
	expect(second).toBe(first);
});
