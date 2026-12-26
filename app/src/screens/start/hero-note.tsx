"use client";

import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import {
	band,
	blend,
	fitType,
	NOTE,
	numeral,
	rim,
	rosette,
	waves,
} from "#/widgets/banknotes/press";
import { Logo } from "@/components/ui/logo";
import { cn } from "@/lib/utils";
import styles from "./hero-note.module.css";

const paper = NOTE[80];
/** Half way between the inks: where the first coupon ends and the second one starts. */
const between = "#833D6E";

const edge =
	(...inks: string[]): Draw =>
	(c, w, h) => {
		c.strokeStyle = blend(c, 0, w, ...inks);
		rim(c, w, h / 2, h > 24 ? 5 : 3.5);
	};
const drawBodyEdge = edge(paper.a, paper.b);

const drawPlate: Draw = (c, w, h) => {
	const inks: [string, string] = [paper.a, paper.b];
	waves(c, w, h, inks);
	rosette(
		c,
		{ id: "1042", tier: 80 },
		{
			cx: w / 2,
			cy: h / 2,
			radius: Math.max(30, Math.min(w / 2 - 10, h / 2 - 8)),
			inks,
			paper: paper.plate,
		},
	);
};

const drawCouponBand =
	(from: string, to: string): Draw =>
	(c, w, h) => {
		c.lineWidth = 0.75;
		c.strokeStyle = blend(c, 0, w, from, to);
		const half = h / 2 - 10;
		band(c, 0, w, h / 2, half, { period: w, pinch: 0.42, wave: w, lines: 22 });
		band(c, 0, w, h / 2, half * 0.34, {
			period: w,
			pinch: 0.5,
			wave: w / 2,
			lines: 6,
			phase: w / 2,
		});
	};

const coupons = [
	[paper.b, between],
	[between, paper.a],
].map(([from = paper.b, to = paper.a]) => ({
	drawEdge: edge(from, to),
	drawBand: drawCouponBand(from, to),
}));

const drawConfidence: Draw = (c, w, h) => {
	const text = "80%";
	const size = Math.min(fitType(c, text, w - 10, h / 0.84), 196);
	numeral(c, text, 0, h - size * 0.03, size, paper);
};

/** The border at the top and at the bottom of every part. */
function Edge({ draw, className }: { draw: Draw; className?: string }) {
	return (
		<span
			className={cn(
				"pointer-events-none absolute inset-x-0 h-6 lg:h-[30px]",
				className,
			)}
		>
			<Engraving draw={draw} />
		</span>
	);
}

export type HeroNoteProps = {
	facts: readonly (readonly [name: string, value: string])[];
	/** Two coupons, USDC. */
	payments: readonly (readonly [label: string, amount: string])[];
};

/** The large note of the first screen: an invented forecast and what the buyer gets when it is wrong. */
export function HeroNote({ facts, payments }: HeroNoteProps) {
	return (
		<figure
			aria-label="Example of a wrong forecast"
			className={cn(styles.note, "text-[15px] leading-[1.35] text-ink")}
		>
			<div className={cn(styles.body, "sm:flex")}>
				<div className="flex min-w-0 flex-col px-5 pt-[34px] pb-3.5 sm:w-[46%] sm:max-w-[360px] sm:pr-6 sm:pb-8 sm:pl-8 lg:pt-11 lg:pb-9">
					<div className="flex items-center justify-between gap-3">
						<Logo label="" aria-hidden="true" className="h-5 w-[91px]" />
						<span
							aria-hidden="true"
							className="font-heading font-medium tracking-[.06em] whitespace-nowrap text-[#a83a33]"
						>
							YK 0001042
						</span>
					</div>
					<p className="mb-4 sm:flex sm:flex-1 sm:flex-col lg:mb-6">
						<span className="relative -ml-1 mt-2.5 mb-1.5 flex h-24 items-end font-heading text-[72px] leading-none font-semibold tracking-[-.04em] sm:min-h-[110px] sm:flex-1">
							<Engraving draw={drawConfidence} />
							<span className="[[data-printed]+&]:text-transparent forced-colors:text-ink">
								80%
							</span>
						</span>{" "}
						confidence
					</p>
					<dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
						{facts.map(([name, value]) => (
							<div key={name}>
								<dt className="text-[#44486b]">{name}</dt>
								<dd className="text-base leading-[1.35] font-semibold">
									{value}
								</dd>
							</div>
						))}
					</dl>
				</div>
				<div className="relative h-[216px] bg-mint-strong sm:mt-6 sm:h-auto sm:min-h-[340px] sm:flex-1 lg:my-[30px] lg:min-h-0">
					<Engraving draw={drawPlate} />
				</div>
				<Edge draw={drawBodyEdge} className="top-0" />
				<Edge draw={drawBodyEdge} className="bottom-0 hidden lg:block" />
			</div>
			{payments.map(([label, amount], i) => {
				const { drawEdge, drawBand } = coupons[i] ?? {
					drawEdge: drawBodyEdge,
					drawBand: drawBodyEdge,
				};
				const last = i === payments.length - 1;
				return (
					<p
						key={label}
						className={cn(
							styles.coupon,
							"flex items-center justify-between gap-3 px-5 sm:px-8 lg:w-[150px] lg:flex-none lg:flex-col lg:gap-0 lg:px-0 lg:pt-11 lg:pb-10 lg:text-center",
							last ? "min-h-[72px] pb-6" : "min-h-12",
						)}
					>
						<Edge draw={drawEdge} className="top-0 hidden lg:block" />
						<span className="lg:min-h-[2.7em] lg:px-3">{label}</span>
						<span className="relative hidden w-full flex-1 lg:my-1.5 lg:block">
							<Engraving draw={drawBand} />
						</span>
						<strong className="shrink-0 font-heading text-[22px] leading-[1.1] font-medium tracking-[-.04em] lg:text-[34px]">
							{amount}{" "}
							<small className="ml-0.5 font-sans text-sm font-normal tracking-normal lg:mt-1.5 lg:ml-0 lg:block">
								USDC
							</small>
						</strong>
						<Edge
							draw={drawEdge}
							className={cn("bottom-0", !last && "hidden lg:block")}
						/>
					</p>
				);
			})}
		</figure>
	);
}
