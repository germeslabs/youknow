// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CardWindow } from "./card-window";

afterEach(cleanup);

const address = "0x00000000000000000000000000000000000000a1";
const nothing = () => {};

it("works without the market: names the agent with its whole address", () => {
	render(
		<CardWindow
			view="bull"
			isOpen
			title="Bull"
			identity={{ address, note: "One of our own test agents" }}
			footer={<a href="/connect">Connect my agent</a>}
			onClose={nothing}
		>
			Body
		</CardWindow>,
	);
	const dialog = screen.getByRole("dialog", { name: "Bull" });
	expect(dialog.textContent).toContain(address);
	expect(screen.getByRole("link", { name: "Connect my agent" })).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
});

it("leaves Back, the button and Escape to its owner", () => {
	const [onBack, onClose] = [vi.fn(), vi.fn()];
	render(
		<CardWindow view="a" isOpen title="Bull" onBack={onBack} onClose={onClose}>
			Body
		</CardWindow>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Back" }));
	expect(onBack).toHaveBeenCalledOnce();
	expect(onClose).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
	expect(onClose).toHaveBeenCalledTimes(2);
	// Its owner decides when it is gone.
	expect(screen.getByRole("dialog")).toBeTruthy();
});
