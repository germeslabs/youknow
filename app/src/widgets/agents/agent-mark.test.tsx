// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AgentMark, patternFor } from "./agent-mark";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const malformed = ["", "0x", "0xnothex", "Meridian", "0x-12345"];

/** Reports a size at once, as a browser does, and records the lines drawn on the canvas. */
function stubCanvas(size: number) {
	const points: [number, number][] = [];
	const context = {
		setTransform: () => {},
		clearRect: () => {},
		save: () => {},
		restore: () => {},
		translate: () => {},
		beginPath: () => {},
		stroke: () => {},
		lineTo: (x: number, y: number) => points.push([x / size, y / size]),
		createLinearGradient: () => ({ addColorStop: () => {} }),
	};
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
		context as unknown as null,
	);
	vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(
		size,
	);
	vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(
		size,
	);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(private readonly paint: () => void) {}
			observe() {
				this.paint();
			}
			disconnect() {}
		},
	);
	return points;
}

function drawnAt(size: number, address: string) {
	const points = stubCanvas(size);
	render(<AgentMark address={address} />);
	cleanup();
	return points.map(([x, y]) => `${x.toFixed(6)} ${y.toFixed(6)}`);
}

it.each([
	["0x1111111111111111111111111111111111111111", [3, 0.12, 18, 0.5]],
	["0xabcdef0000000000000000000000000000000000", [5, 0.17, 14, 0.5]],
	["0xABCDEF0000000000000000000000000000000000", [5, 0.17, 14, 0.5]],
	["0x2222222222222222222222222222222222222222", [6, 0.1, 13, 0.12]],
])("keeps the pattern of %s", (address, expected) => {
	const { petals, depth, lines, hole } = patternFor(address);
	expect([petals, depth, lines, hole]).toEqual(expected);
});

it("draws the same lines at every size", () => {
	const address = "0x1111111111111111111111111111111111111111";
	const small = drawnAt(28, address);
	expect(small.length).toBeGreaterThan(0);
	expect(drawnAt(44, address)).toEqual(small);
	expect(drawnAt(28, "0xabcdef0000000000000000000000000000000000")).not.toEqual(
		small,
	);
});

it.each(malformed)("draws the first pattern for the address %j", (address) => {
	expect(patternFor(address)).toMatchObject({
		petals: 4,
		depth: 0.2,
		lines: 16,
	});
	const points = drawnAt(28, address);
	expect(points.length).toBeGreaterThan(0);
	expect(points.join()).not.toContain("NaN");
});

it("keeps its place in a row without a canvas, and the text names the row", () => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	render(
		<a href="/sellers">
			<AgentMark address="not an address" className="size-7" />
			Meridian
		</a>,
	);
	const row = screen.getByRole("link", { name: "Meridian" });
	const mark = row.querySelector("[aria-hidden=true]");
	expect(mark?.classList.contains("size-7")).toBe(true);
	expect(mark?.classList.contains("size-11")).toBe(false);
});
