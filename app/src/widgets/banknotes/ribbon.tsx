"use client";

import { type Draw, Engraving } from "./engraving";
import { band, blend } from "./press";

const drawRibbon: Draw = (c, w, h) => {
	const period = w / Math.max(2, Math.round(w / 320));
	c.strokeStyle = blend(c, 0, w, "#2B34B5", "#DB4527", "#2B34B5");
	c.lineWidth = 0.85;
	band(c, 0, w, h / 2, h / 2 - 6, {
		period,
		pinch: 0.2,
		wave: period / 2,
		lines: 26,
	});
	band(c, 0, w, h / 2, h / 2 - 18, {
		period,
		pinch: 0.2,
		wave: period,
		lines: 18,
		phase: period / 2,
	});
};

/** The engraved band above the footer. */
export function Ribbon() {
	return (
		<div className="relative h-[110px] md:h-[170px]">
			<Engraving draw={drawRibbon} />
		</div>
	);
}
