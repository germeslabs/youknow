"use client";

import { useMemo, useState } from "react";
import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import { blend, NOTE, paperFor } from "#/widgets/banknotes/press";
import { DisplayText } from "@/components/ui/display-text";
import { Heading } from "@/components/ui/heading";
import { Slider } from "@/components/ui/slider";
import { Stat, StatGroup } from "@/components/ui/stat";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

type Paper = keyof typeof NOTE;

const TAU = Math.PI * 2;

const RAYS = 8;

/**
 * Ellipses turned around one centre. Not a rosette: those belong to the notes of sellers. `risk` goes from 0 to 1 and
 * changes the outline: a plain ring at 0, a star with long rays at 1.
 */
const orbits =
	({ a, b }: (typeof NOTE)[Paper], risk: number): Draw =>
	(c, w, h) => {
		const radius = w / 2 - 2;
		const width = 0.62 - 0.42 * risk;
		c.translate(w / 2, h / 2);
		c.strokeStyle = blend(c, -radius, radius, a, b);
		c.lineWidth = Math.max(0.6, Math.min(0.9, radius / 190));
		const count = 48;
		for (let i = 0; i < count; i++) {
			const angle = (i / count) * Math.PI;
			// The ellipses between two rays are shorter.
			const length = 1 - 0.42 * risk * (0.5 - 0.5 * Math.cos(RAYS * angle));
			c.beginPath();
			c.ellipse(
				0,
				0,
				radius * length,
				radius * width * ((1 + length) / 2),
				angle,
				0,
				TAU,
			);
			c.stroke();
		}
	};

/** The visitor chooses how sure the seller is and sees the seller's risk grow. Starts with the most confident one. */
export function StakeSlider({
	price,
	stakes,
}: {
	price: string;
	/** From the least to the most confident seller, one for each percent. */
	stakes: readonly { confidence: number; earns: string; pays: string }[];
}) {
	const [index, setIndex] = useState(stakes.length - 1);
	const stake = stakes[index];
	const most = stakes.at(-1);
	const paper = paperFor(stake?.confidence ?? 0);
	const draw = useMemo(
		() => orbits(NOTE[paper], index / (stakes.length - 1)),
		[paper, index, stakes.length],
	);
	if (!stake || !most) return null;
	const { confidence, earns, pays } = stake;
	return (
		<div
			className={cn(
				NOTE[paper].paperClass,
				"grid rounded-lg px-5 pt-8 pb-6 transition-colors duration-300 motion-reduce:transition-none md:px-12 md:py-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10",
			)}
		>
			<div className="min-w-0 lg:self-end">
				<Heading size="section">Sellers can’t just say 80%</Heading>
				<p className="mt-7 mb-3 font-heading text-[30px] leading-none font-medium tracking-[-.03em] whitespace-nowrap md:mt-9 md:text-[40px]">
					“I’m{" "}
					<DisplayText size="percent" style={{ color: NOTE[paper].a }}>
						{confidence}%
					</DisplayText>{" "}
					sure”
				</p>
				<Slider
					className="block max-w-[420px]"
					aria-label="How sure the seller is"
					aria-valuetext={`${confidence}% sure`}
					min={0}
					max={stakes.length - 1}
					value={index}
					onChange={(event) => setIndex(Number(event.target.value))}
				/>
			</div>
			{/* On a phone the drawing is next to the slider, so that both are in sight. */}
			<div
				aria-hidden="true"
				className="mx-auto my-5 grid aspect-square w-full max-w-[240px] place-items-center md:max-w-[300px] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:my-0 lg:max-w-none"
			>
				<div
					className="relative aspect-square transition-[width] duration-200 ease-out motion-reduce:transition-none"
					// The area of the drawing is the amount that the seller pays.
					style={{
						width: `${100 * Math.sqrt(Number(pays) / Number(most.pays))}%`,
					}}
				>
					<Engraving draw={draw} />
				</div>
			</div>
			<div className="min-w-0 lg:mt-6 lg:self-start">
				<StatGroup className="grid max-w-[480px] grid-cols-2 gap-x-6 md:gap-x-6">
					{[
						["All three right", "the seller earns", earns],
						["All three wrong", "the seller pays the buyer", pays],
					].map(([when, what, amount]) => (
						<Stat
							key={when}
							label={when}
							description={what}
							value={amount}
							unit="USDC"
							size="amount"
						/>
					))}
				</StatGroup>
				<Text size="detail" className="mt-5 max-w-[60ch] text-pretty">
					The forecast costs {price} USDC. When all three calls are wrong, the
					buyer also gets this price back.
				</Text>
			</div>
		</div>
	);
}
