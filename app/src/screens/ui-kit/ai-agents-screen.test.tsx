// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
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
