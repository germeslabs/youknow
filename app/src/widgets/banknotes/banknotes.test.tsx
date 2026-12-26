// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Banknote,
	ConfidenceNote,
	GuillocheRibbon,
	GuillocheRosette,
	SellerAvatar,
} from ".";
import { hash, plateFor } from "./press";

const checksum = "0x84B2c1F05d3E9a7640bC28Fe51d90A73E64819F3";
const other = "0xD70E48a92Bf6137cD05e84A1b39F62c0D8157C24";

afterEach(cleanup);

describe("the drawing of a seller", () => {
	it("is the same for the mixed and the lower case form of an address", () => {
		const lower = checksum.toLowerCase();
		expect(hash(checksum)).toBe(hash(lower));
		for (const tier of [60, 70, 80] as const)
			expect(plateFor({ id: checksum, tier })).toEqual(
				plateFor({ id: lower, tier }),
			);
	});

	it("differs between sellers in the small form too", () => {
		const drawings = Array.from({ length: 200 }, (_, i) => {
			const id = `0x${i.toString(16).padStart(40, "0")}`;
			const { n, small } = plateFor({ id, tier: 80 });
			return JSON.stringify([n, small]);
		});
		// Three numbers of petals, holes and depths, and two shapes.
		expect(new Set(drawings).size).toBeGreaterThan(45);
	});

	it("keeps the small form inside its circle, with an open middle", () => {
		for (let i = 0; i < 200; i++) {
			const [hole, petals] = plateFor({ id: `0x${i}`, tier: 80 }).small;
			if (!hole || !petals) throw new Error("Two edges expected");
			expect(petals.r + petals.a).toBeLessThan(1);
			expect(petals.r - petals.a - hole.r).toBeGreaterThan(0.3);
		}
	});
});

function Page({ seconds, address }: { seconds: number; address: string }) {
	return (
		<>
			<p>{seconds}</p>
			<SellerAvatar address={address} />
			<GuillocheRosette address={address} />
			<GuillocheRibbon variant="fan" />
			<ConfidenceNote address={address} confidence={71} call="ETH will rise" />
			<Banknote
				state="sealed"
				address={address}
				label="Round 14"
				caption="Opens at 12:00"
				stub={{ amount: "+7.52", caption: "from the deposit" }}
			/>
		</>
	);
}

describe("printing", () => {
	const observed = vi.fn();
	const cleared = vi.fn();

	beforeEach(() => {
		observed.mockClear();
		cleared.mockClear();
		// jsdom has no canvas and no layout. Every method of this context does nothing.
		const context = new Proxy(
			{ clearRect: cleared } as Record<string, unknown>,
			{
				get: (target, name: string) =>
					target[name] ??
					(() => ({ addColorStop: () => undefined, width: 10 })),
			},
		);
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
			context as never,
		);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(320);
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(164);
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(private paint: () => void) {}
				observe() {
					observed();
					this.paint();
				}
				disconnect() {}
			},
		);
	});
	afterEach(() => vi.unstubAllGlobals());

	it("does not repeat when only the parent changes", () => {
		const page = render(<Page seconds={1} address={checksum} />);
		const [observers, paints] = [observed, cleared].map(
			(mock) => mock.mock.calls.length,
		);
		expect(observers).toBe(7);
		expect(paints).toBeGreaterThanOrEqual(7);

		page.rerender(<Page seconds={2} address={checksum} />);
		expect(observed).toHaveBeenCalledTimes(observers ?? 0);
		expect(cleared).toHaveBeenCalledTimes(paints ?? 0);

		// The avatar, the rosette and the two notes. The ribbons and the number stay.
		page.rerender(<Page seconds={2} address={other} />);
		expect(observed).toHaveBeenCalledTimes(7 + 4);
	});
});
