"use client";
import { useCallback, useEffect, useRef } from "react";
import {
	band,
	blend,
	type Ctx,
	canvasFor,
	edge,
	hash,
	lattice,
	layRosette,
	NOTE,
	note,
	numeral,
	printRosette,
	sheet,
	type Tier,
	waves,
} from "./press";

export type Paper = keyof typeof NOTE;
type Print = {
	paper: Paper;
	/** The full address. A shortened one gives another drawing. */
	address: string;
	cut?: boolean;
};
export type Draw = (c: Ctx, w: number, h: number) => void;

/** Prints again whenever `draw` changes, so callers keep it in `useCallback`. */
export function Engraving({ draw }: { draw: Draw }) {
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const node = ref.current;
		if (
			!node ||
			typeof ResizeObserver === "undefined" ||
			!node.getContext("2d")
		)
			return;
		function paint() {
			if (!node?.isConnected) return;
			const { clientWidth: w, clientHeight: h } = node;
			if (!w || !h) return;
			draw(canvasFor(node, w, h), w, h);
			node.dataset.printed = "true";
		}
		const observer = new ResizeObserver(paint);
		observer.observe(node);
		document.fonts?.addEventListener("loadingdone", paint);
		return () => {
			observer.disconnect();
			document.fonts?.removeEventListener("loadingdone", paint);
		};
	}, [draw]);
	return <canvas className="absolute inset-0 size-full" ref={ref} />;
}

export function BanknotePattern({
	paper,
	address,
	cut,
	held,
	confidenceNote,
}: { held?: boolean; confidenceNote?: boolean } & Print) {
	const draw = useCallback<Draw>(
		(c, w, h) => {
			const tier = paper === "navy" || paper === 0 ? 80 : paper;
			if (confidenceNote) {
				const small = w < 440;
				sheet(
					c,
					w,
					h,
					NOTE[paper],
					address,
					tier,
					small ? w - 22 : w - 96,
					small ? h / 2 : h * 0.62,
					small ? 52 : 104,
					Number(!!cut),
					small ? 1.8 : 2.6,
				);
			} else
				note(c, w, h, NOTE[paper], address, tier, held ? 2 : Number(!!cut));
		},
		[paper, address, cut, held, confidenceNote],
	);
	return <Engraving draw={draw} />;
}

export function GuillocheRibbon({
	paper = "navy",
	variant = "band",
}: {
	paper?: Paper;
	variant?: "band" | "stub" | "fan";
}) {
	const draw = useCallback<Draw>(
		(c, w, h) => {
			const k = NOTE[paper];
			if (variant === "stub") return edge(c, w, h, k.b, k.a);
			const fan = variant === "fan";
			if (fan && paper === 80) {
				const top = w < 440 ? 62 : 76;
				c.save();
				c.translate(0, top);
				waves(c, w, h - top, k);
				c.restore();
				c.save();
				c.beginPath();
				c.rect(0, top, w, h);
				c.clip();
				layRosette(
					c,
					printRosette(
						{ id: "fan", tier: 80 },
						w < 440 ? 84 : 150,
						[k.a, k.b],
						k.plate,
					),
					w / 2,
					h + 4,
				);
				c.restore();
			}
			c.strokeStyle = blend(c, 0, w, k.a, k.b, k.a);
			c.lineWidth = 0.75;
			band(c, 0, w, fan ? 9 : h / 2, fan ? 3 : h * 0.44, {
				period: 48,
				pinch: fan ? 1 : 0.4,
				wave: 24,
				lines: fan ? 4 : 10,
			});
		},
		[paper, variant],
	);
	return <Engraving draw={draw} />;
}

export function GuillocheRosette({
	address,
	paper = 80,
	cut,
}: Omit<Print, "paper"> & { paper?: Paper }) {
	const draw = useCallback<Draw>(
		(c, w, h) => {
			const k = NOTE[paper];
			layRosette(
				c,
				printRosette(
					{ id: address, tier: paper === "navy" || !paper ? 80 : paper },
					Math.min(w, h) * 0.48,
					[k.a, k.b],
					k.paper,
				),
				w / 2,
				h / 2,
				Number(!!cut),
			);
		},
		[address, paper, cut],
	);
	return <Engraving draw={draw} />;
}

const marks = [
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
export function SellerAvatar({
	address,
	size = 44,
}: {
	/** The full address. A shortened one gives another drawing. */
	address: string;
	size?: number;
}) {
	const draw = useCallback<Draw>(
		(c, w) => {
			const seed = hash(address),
				R = w / 2,
				[n, d, m] = marks[seed % marks.length] ?? marks[0],
				hole = [0.26, 0.5, 0.12][Math.floor(seed / 13) % 3] ?? 0.26;
			c.translate(R, R);
			c.strokeStyle = blend(c, -R, R, NOTE[80].a, NOTE[80].b);
			c.lineWidth = R > 30 ? 0.8 : 0.9;
			lattice(
				c,
				() => R * hole,
				(t) => R * (0.97 - d + d * Math.cos(n * t)),
				n,
				m,
			);
		},
		[address],
	);
	return (
		<span
			role="img"
			aria-label={address}
			className="relative inline-grid shrink-0 place-items-center font-mono text-xs"
			style={{ width: size, height: size }}
		>
			<Engraving draw={draw} />
			<span className="[[data-printed]+&]:hidden">{address.slice(-3)}</span>
		</span>
	);
}

export function BanknoteNumeral({
	confidence,
	paper,
}: {
	confidence: number;
	paper: Tier;
}) {
	const text = `${confidence}%`;
	const draw = useCallback<Draw>(
		(c, w, h) => {
			const size = Math.min(h / 1.2, w / (text.length * 0.8));
			numeral(c, text, -2, h / 2 + size * 0.38, size, NOTE[paper]);
		},
		[text, paper],
	);
	return (
		<span className="relative inline-block font-heading font-semibold leading-[1.2] tracking-[-.04em]">
			<Engraving draw={draw} />
			<span className="pr-[.15em] [[data-printed]+&]:text-transparent forced-colors:text-ink">
				{text}
			</span>
		</span>
	);
}
