// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type DrawChart, LineChart } from "./line-chart";

let repaint: () => void;
let width: number;
const disconnect = vi.fn();
const fonts = new EventTarget();

beforeEach(() => {
	width = 300;
	disconnect.mockClear();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(run: () => void) {
				repaint = run;
			}
			observe() {
				repaint();
			}
			disconnect = disconnect;
		},
	);
	Object.defineProperty(document, "fonts", {
		value: fonts,
		configurable: true,
	});
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
		setTransform() {},
		clearRect() {},
	} as unknown as null);
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
		() => width,
	);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
});

afterEach(() => {
	cleanup();
	Reflect.deleteProperty(document, "fonts");
	vi.unstubAllGlobals();
});

/** The points stand at equal distances over the whole width. */
const drawOf =
	(...values: number[]): DrawChart =>
	(_, w) =>
		values.map((value, i) => ({
			x: (i / Math.max(1, values.length - 1)) * w,
			y: 50,
			when: `10:0${i}`,
			value: `${value}%`,
		}));

const chart = () => screen.getByRole("slider", { name: "Price" });
const text = () => chart().getAttribute("aria-valuetext");
const press = (key: string) => fireEvent.keyDown(chart(), { key });

it("reads the nearest point under the pointer and goes back to the last one", () => {
	render(<LineChart draw={drawOf(0, 1, -1)} label="Price" />);
	expect(text()).toBe("10:02 -1%");
	fireEvent.pointerMove(chart(), { clientX: 140 });
	expect(text()).toBe("10:01 1%");
	expect(screen.getByText("1%")).toBeTruthy();
	fireEvent.pointerLeave(chart());
	expect(text()).toBe("10:02 -1%");
	expect(screen.queryByText("-1%")).toBeNull();
	fireEvent.pointerDown(chart(), { clientX: 10 });
	expect(text()).toBe("10:00 0%");
	fireEvent.blur(chart());
	expect(text()).toBe("10:02 -1%");
});

it("stops at both ends with the arrow keys", () => {
	render(<LineChart draw={drawOf(0, 1, -1)} label="Price" />);
	press("ArrowRight");
	press("ArrowRight");
	expect(text()).toBe("10:02 -1%");
	for (let i = 0; i < 5; i++) press("ArrowLeft");
	expect(text()).toBe("10:00 0%");
	expect(chart().getAttribute("aria-valuenow")).toBe("0");
	expect(chart().getAttribute("aria-valuemax")).toBe("2");
});

it("keeps the chosen point when a new one comes and when the size changes", () => {
	const { rerender } = render(
		<LineChart draw={drawOf(0, 1, -1)} label="Price" />,
	);
	press("ArrowLeft");
	press("ArrowLeft");
	expect(text()).toBe("10:01 1%");
	rerender(<LineChart draw={drawOf(0, 1, -1, 3)} label="Price" />);
	expect(text()).toBe("10:01 1%");
	act(() => {
		width = 90;
		repaint();
	});
	expect(text()).toBe("10:01 1%");
	expect(chart().querySelector<HTMLElement>("i")?.style.left.slice(0, 2)).toBe(
		"30",
	);
});

it("says that there is nothing to read, and reads a single point", () => {
	const { rerender } = render(
		<LineChart draw={drawOf()} label="Price" emptyText="No prices yet" />,
	);
	press("ArrowLeft");
	fireEvent.pointerMove(chart(), { clientX: 10 });
	expect(text()).toBe("No prices yet");
	expect(screen.getByText("No prices yet")).toBeTruthy();
	rerender(<LineChart draw={drawOf(5)} label="Price" />);
	press("ArrowLeft");
	expect(text()).toBe("10:00 5%");
});

it("stops listening when it leaves the page", () => {
	const draw = vi.fn(drawOf(1));
	const { unmount } = render(<LineChart draw={draw} label="Price" />);
	fonts.dispatchEvent(new Event("loadingdone"));
	expect(draw).toHaveBeenCalledTimes(2);
	unmount();
	fonts.dispatchEvent(new Event("loadingdone"));
	expect(draw).toHaveBeenCalledTimes(2);
	expect(disconnect).toHaveBeenCalledOnce();
});
