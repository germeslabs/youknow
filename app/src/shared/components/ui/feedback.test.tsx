// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Alert } from "./alert";
import { EmptyState, ErrorState, LoadingState } from "./state";
import { Toast } from "./toast";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it("announces an alert only when it reports a new event", () => {
	const { rerender } = render(<Alert tone="bad" title="Nothing was charged" />);
	expect(screen.queryByRole("alert")).toBeNull();
	rerender(<Alert live tone="bad" title="Nothing was charged" />);
	expect(screen.getByRole("alert").textContent).toBe("Nothing was charged");
	rerender(<Alert live tone="good" title="Paid" />);
	expect(screen.queryByRole("alert")).toBeNull();
	expect(screen.getByRole("status").textContent).toBe("Paid");
});

it("keeps the toast region on the page and gives every text its full time", () => {
	vi.useFakeTimers();
	const dismiss = vi.fn();
	const { rerender } = render(<Toast onDismiss={dismiss} />);
	const region = screen.getByRole("status");
	act(() => vi.advanceTimersByTime(10_000));
	expect(dismiss).not.toHaveBeenCalled();

	rerender(<Toast onDismiss={dismiss}>Copied</Toast>);
	expect(screen.getByRole("status")).toBe(region);
	act(() => vi.advanceTimersByTime(4000));
	rerender(<Toast onDismiss={dismiss}>Saved</Toast>);
	act(() => vi.advanceTimersByTime(4000));
	expect(dismiss).not.toHaveBeenCalled();
	act(() => vi.advanceTimersByTime(1000));
	expect(dismiss).toHaveBeenCalledOnce();
});

it("does not restart the time when only the callback changes", () => {
	vi.useFakeTimers();
	const dismiss = vi.fn();
	const { rerender } = render(<Toast onDismiss={() => {}}>Copied</Toast>);
	act(() => vi.advanceTimersByTime(3000));
	rerender(<Toast onDismiss={() => dismiss()}>Copied</Toast>);
	act(() => vi.advanceTimersByTime(2000));
	expect(dismiss).toHaveBeenCalledOnce();
});

it("treats the same text with a new number as a new note", () => {
	vi.useFakeTimers();
	const dismiss = vi.fn();
	const note = (id: number) => (
		<Toast noteId={id} onDismiss={dismiss}>
			Saved
		</Toast>
	);
	const { rerender } = render(note(1));
	const text = screen.getByRole("status").firstChild;
	act(() => vi.advanceTimersByTime(4000));
	rerender(note(2));
	expect(screen.getByRole("status").firstChild).not.toBe(text);
	act(() => vi.advanceTimersByTime(4000));
	expect(dismiss).not.toHaveBeenCalled();
	act(() => vi.advanceTimersByTime(1000));
	expect(dismiss).toHaveBeenCalledOnce();
});

it("waits while the pointer is on the toast", () => {
	vi.useFakeTimers();
	const dismiss = vi.fn();
	render(<Toast onDismiss={dismiss}>Copied</Toast>);
	const toast = screen.getByRole("status");
	fireEvent.pointerEnter(toast);
	act(() => vi.advanceTimersByTime(20_000));
	expect(dismiss).not.toHaveBeenCalled();
	fireEvent.pointerLeave(toast);
	act(() => vi.advanceTimersByTime(5000));
	expect(dismiss).toHaveBeenCalledOnce();
});

it("offers a way out of an error", () => {
	const retry = vi.fn();
	render(
		<ErrorState
			title="We can’t check it now"
			retryLabel="Check again"
			onRetry={retry}
			action={<a href="/market">Market</a>}
		>
			Your payment may still be on its way.
		</ErrorState>,
	);
	expect(screen.getByRole("alert").textContent).toContain(
		"Your payment may still be on its way.",
	);
	fireEvent.click(screen.getByRole("button", { name: "Check again" }));
	expect(retry).toHaveBeenCalledExactlyOnceWith();
	expect(screen.getByRole("link", { name: "Market" })).toBeTruthy();
});

it("reports loading politely and shows no button without an action", () => {
	render(
		<>
			<LoadingState level={3} title="On its way" />
			<EmptyState title="No sellers" />
		</>,
	);
	expect(screen.getByRole("status").textContent).toBe("On its way");
	expect(
		screen.getByRole("heading", { level: 3, name: "On its way" }),
	).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
});
