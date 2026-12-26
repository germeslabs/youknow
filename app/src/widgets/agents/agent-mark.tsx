"use client";

import { useCallback } from "react";
import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import { blend, lattice } from "#/widgets/banknotes/press";
import { cn } from "@/lib/utils";

/** Petals, their depth and the number of lines. */
const flowers = [
	[4, 0.2, 16],
	[8, 0.12, 11],
	[14, 0.06, 7],
	[3, 0.22, 18],
	[5, 0.17, 14],
	[6, 0.2, 12],
	[12, 0.09, 8],
	[7, 0.1, 12],
	[10, 0.13, 9],
	[5, 0.08, 15],
	[9, 0.18, 9],
	[3, 0.12, 18],
	[6, 0.1, 13],
] as const;

/** An address always gets the same drawing, but so do many others. A malformed address gets the first one. */
export function patternFor(address: string) {
	const index = 36 + (Number.parseInt(address.slice(2, 8), 16) % 440);
	const [petals, depth, lines] = flowers[index % 13] ?? flowers[0];
	return { petals, depth, lines, hole: index % 2 ? 0.5 : 0.12 };
}

/** The engraved mark of an agent. It is decoration and not an identity: the name must stand beside it. */
export function AgentMark({
	address,
	className,
}: {
	address: string;
	/** Sets another size than 44 px. Width and height must be equal. */
	className?: string | undefined;
}) {
	const draw = useCallback<Draw>(
		(c, w) => {
			const { petals, depth, lines, hole } = patternFor(address);
			const radius = w / 2;
			c.save();
			c.translate(radius, radius);
			c.strokeStyle = blend(c, -radius, radius, "#2B34B5", "#DB4527");
			c.lineWidth = radius > 30 ? 0.8 : 0.9;
			lattice(
				c,
				() => radius * hole,
				(angle) => radius * (0.97 - depth + depth * Math.cos(petals * angle)),
				petals,
				lines,
			);
			c.restore();
		},
		[address],
	);
	return (
		<span
			className={cn("relative block size-11 shrink-0", className)}
			aria-hidden="true"
		>
			<Engraving draw={draw} />
		</span>
	);
}
