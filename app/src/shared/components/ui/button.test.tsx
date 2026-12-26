// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Button } from "./button";
import { ButtonGroup } from "./button-group";
import { CopyButton } from "./copy-button";
import { IconButton } from "./icon-button";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	Reflect.deleteProperty(navigator, "clipboard");
});

it("keeps navigation semantic and merges classes on the slotted anchor", () => {
	render(
		<Button variant="outline" size="sm" className="px-1" asChild>
			<a href="/prototype.html">Market</a>
		</Button>,
	);
	const link = screen.getByRole("link", { name: "Market" });
	expect(link.dataset).toMatchObject({
		slot: "button",
		variant: "outline",
		size: "sm",
	});
	expect(link.classList.contains("px-1")).toBe(true);
	expect(link.hasAttribute("type")).toBe(false);
	expect(screen.queryByRole("button")).toBeNull();
});

it("only submits a form when explicitly requested", () => {
	const submit = vi.fn((event) => event.preventDefault());
	render(
		<form onSubmit={submit}>
			<Button fullWidth>Preview</Button>
			<Button type="submit">Send</Button>
		</form>,
	);
	const preview = screen.getByRole("button", { name: "Preview" });
	expect(preview.classList.contains("w-full")).toBe(true);
	fireEvent.click(preview);
	expect(submit).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	expect(submit).toHaveBeenCalledOnce();
});

it("names the icon and its group and respects disabled controls", () => {
	const click = vi.fn();
	render(
		<ButtonGroup aria-label="Copies">
			<IconButton aria-label="Add a copy" size="sm" disabled onClick={click}>
				+
			</IconButton>
		</ButtonGroup>,
	);
	const button = screen.getByRole("button", { name: "Add a copy" });
	expect(screen.getByRole("group", { name: "Copies" }).contains(button)).toBe(
		true,
	);
	expect(button.dataset).toMatchObject({
		slot: "icon-button",
		size: "icon-sm",
	});
	fireEvent.click(button);
	expect(click).not.toHaveBeenCalled();
});

it("waits for one clipboard write, announces success and resets", async () => {
	vi.useFakeTimers();
	const write = Promise.resolve();
	const writeText = vi.fn(() => write);
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText },
	});
	render(<CopyButton text="sample">Copy address</CopyButton>);
	const button = screen.getByRole("button", { name: "Copy address" });
	fireEvent.click(button);
	fireEvent.click(button);
	expect(writeText).toHaveBeenCalledExactlyOnceWith("sample");
	expect(button.getAttribute("aria-busy")).toBe("true");
	await act(async () => write);
	expect(screen.getByRole("status").textContent).toBe("Copied");
	act(() => vi.advanceTimersByTime(2500));
	expect(button.textContent).toBe("Copy address");
	expect(screen.getByRole("status").textContent).toBe("");
});

it("reports missing clipboard support and allows a retry after denial", async () => {
	render(<CopyButton text="sample" />);
	const button = screen.getByRole("button", { name: "Copy" });
	fireEvent.click(button);
	expect(screen.getByRole("status").textContent).toBe("Copy failed");
	const writeText = vi
		.fn()
		.mockRejectedValueOnce(new Error("Denied"))
		.mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText },
	});
	await act(async () => button.click());
	expect(button.textContent).toBe("Copy failed");
	await act(async () => button.click());
	expect(button.textContent).toBe("Copied");
});
