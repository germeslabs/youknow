// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ConfirmationDialog } from "./confirmation-dialog";
import { Dialog, DialogContent, DialogTrigger } from "./dialog";
import { Popover } from "./popover";

let isPhone = false;

/** Called with `new`, so it can’t be an arrow function. */
function observeNothing() {
	return { observe() {}, unobserve() {}, disconnect() {} };
}

beforeEach(() => {
	isPhone = false;
	// jsdom has neither of these.
	vi.stubGlobal("matchMedia", () => ({
		matches: isPhone,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	vi.stubGlobal("ResizeObserver", observeNothing);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("names a dialog, closes it with Escape and returns the focus", async () => {
	render(
		<Dialog>
			<DialogTrigger>Open</DialogTrigger>
			<DialogContent title="Choose a wallet" description="To buy a forecast" />
		</Dialog>,
	);
	const trigger = screen.getByRole("button", { name: "Open" });
	trigger.focus();
	fireEvent.click(trigger);
	const dialog = screen.getByRole("dialog", { name: "Choose a wallet" });
	expect(dialog.contains(document.activeElement)).toBe(true);
	fireEvent.keyDown(dialog, { key: "Escape" });
	expect(screen.queryByRole("dialog")).toBeNull();
	await waitFor(() => expect(document.activeElement).toBe(trigger));
});

function RightPanel() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open
			</button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent
					placement="right"
					title="Meridian"
					description="A seller"
					back={<button type="button">Back</button>}
				>
					<button type="button">Ask</button>
				</DialogContent>
			</Dialog>
		</>
	);
}

function openRightPanel() {
	render(<RightPanel />);
	const opener = screen.getByRole("button", { name: "Open" });
	opener.focus();
	fireEvent.click(opener);
	return { opener, panel: screen.getByRole("dialog", { name: "Meridian" }) };
}

it("describes a panel on the right and keeps Tab inside it", () => {
	const { panel } = openRightPanel();
	const description = panel.getAttribute("aria-describedby") ?? "";
	expect(document.getElementById(description)?.textContent).toBe("A seller");
	const buttons = within(panel).getAllByRole("button");
	expect(
		buttons.map((button) => button.ariaLabel ?? button.textContent),
	).toEqual(["Back", "Close", "Ask"]);
	const [first, , last] = buttons;
	last?.focus();
	fireEvent.keyDown(panel, { key: "Tab" });
	expect(document.activeElement).toBe(first);
	fireEvent.keyDown(panel, { key: "Tab", shiftKey: true });
	expect(document.activeElement).toBe(last);
});

it.each(["Escape", "Close", "a press outside"])(
	"closes a panel on the right with %s and returns the focus",
	async (way) => {
		const { opener, panel } = openRightPanel();
		if (way === "Escape") fireEvent.keyDown(panel, { key: "Escape" });
		else if (way === "Close")
			fireEvent.click(screen.getByRole("button", { name: "Close" }));
		else {
			// Radix listens for a press only after the one that opened the window.
			await new Promise((resolve) => setTimeout(resolve));
			const overlay = document.querySelector("[data-slot=dialog-overlay]");
			fireEvent.pointerDown(overlay as Element);
			fireEvent.click(overlay as Element);
		}
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(opener));
	},
);

function renderQuestion() {
	const confirm = vi.fn();
	const cancel = vi.fn();
	render(
		<ConfirmationDialog
			trigger={<button type="button">Buy</button>}
			title="Buy it?"
			description="You can’t cancel it."
			confirmLabel="Pay 5.00 USDC"
			onConfirm={confirm}
			onCancel={cancel}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Buy" }));
	return { confirm, cancel };
}

it("starts a confirmation on the cancel button and confirms once", () => {
	const { confirm, cancel } = renderQuestion();
	expect(screen.getByRole("alertdialog", { name: "Buy it?" })).toBeTruthy();
	expect(document.activeElement?.textContent).toBe("Not now");
	fireEvent.click(screen.getByRole("button", { name: "Pay 5.00 USDC" }));
	expect(confirm).toHaveBeenCalledExactlyOnceWith();
	expect(cancel).not.toHaveBeenCalled();
	expect(screen.queryByRole("alertdialog")).toBeNull();
});

it.each(["button", "Escape"])("cancels a confirmation with the %s", (way) => {
	const { confirm, cancel } = renderQuestion();
	if (way === "Escape") {
		fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
	} else {
		fireEvent.click(screen.getByRole("button", { name: "Not now" }));
	}
	expect(cancel).toHaveBeenCalledOnce();
	expect(confirm).not.toHaveBeenCalled();
	expect(screen.queryByRole("alertdialog")).toBeNull();
});

it.each([
	[false, "popover-content"],
	[true, "dialog-content"],
])("opens filters in the form for the screen, phone: %s", (phone, slot) => {
	isPhone = phone;
	render(
		<Popover title="Filters" trigger={<button type="button">Open</button>}>
			<p>Price</p>
		</Popover>,
	);
	const trigger = screen.getByRole("button", { name: "Open" });
	fireEvent.click(trigger);
	const panel = screen.getByRole("dialog", { name: "Filters" });
	expect(panel.dataset.slot).toBe(slot);
	expect(trigger.getAttribute("aria-expanded")).toBe("true");
});

function OpenedByState({ window }: { window: "dialog" | "confirmation" }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open
			</button>
			{window === "dialog" ? (
				<Dialog open={open} onOpenChange={setOpen}>
					<DialogContent title="Window" />
				</Dialog>
			) : (
				<ConfirmationDialog
					open={open}
					onOpenChange={setOpen}
					title="Window"
					description="You can’t cancel it."
					confirmLabel="Pay"
					onConfirm={() => {}}
				/>
			)}
		</>
	);
}

it.each([
	["dialog", "Close"],
	["confirmation", "Not now"],
	["confirmation", "Pay"],
] as const)(
	"returns the focus from a %s without a trigger after %s",
	async (window, answer) => {
		render(<OpenedByState window={window} />);
		const opener = screen.getByRole("button", { name: "Open" });
		opener.focus();
		fireEvent.click(opener);
		const button = screen.getByRole("button", { name: answer });
		expect(document.activeElement).not.toBe(opener);
		fireEvent.click(button);
		await waitFor(() => expect(document.activeElement).toBe(opener));
	},
);
