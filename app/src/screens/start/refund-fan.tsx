"use client";

import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import {
	blend,
	NOTE,
	numeral,
	rim,
	rosette,
	waves,
} from "#/widgets/banknotes/press";

type Confidence = keyof typeof NOTE;

const slip =
	(confidence: Confidence): Draw =>
	(c, w, h) => {
		const ink = NOTE[confidence];
		const small = w < 560;
		const top = small ? 76 : 100;
		// Only the front slip is seen as a whole.
		if (confidence === 80) {
			const inks: [string, string] = [ink.a, ink.b];
			c.save();
			c.beginPath();
			c.rect(0, top, w, h - top);
			c.clip();
			c.fillStyle = ink.plate;
			c.fillRect(0, top, w, h - top);
			c.translate(0, top);
			waves(c, w, h - top, inks);
			c.translate(0, -top);
			rosette(
				c,
				{ id: "v80", tier: 80 },
				{
					cx: w / 2,
					cy: h + (small ? 4 : 10),
					radius: small ? 104 : 200,
					inks,
					paper: ink.plate,
				},
			);
			c.restore();
		}
		c.strokeStyle = blend(c, 0, w, ink.a, ink.b, ink.a);
		rim(c, w, 11, 3.5);
		numeral(
			c,
			`${confidence}%`,
			small ? 13 : 26,
			small ? 58 : 77,
			small ? 42 : 64,
			ink,
		);
	};
const draws = { 60: slip(60), 70: slip(70), 80: slip(80) };

/** What the buyer gets back for the same wrong forecast at each confidence of the seller. */
export function RefundFan({
	refunds,
}: {
	refunds: readonly { confidence: Confidence; back: string }[];
}) {
	return (
		<ol className="@container mx-auto w-full max-w-[860px] text-ink">
			{refunds.map(({ confidence, back }) => (
				<li
					key={confidence}
					className="relative flex h-[230px] items-start justify-between overflow-hidden rounded-md pt-7 pr-4 pl-4 font-heading tracking-[-.04em] shadow-[0_0_1px_rgb(10_14_50/.45),0_8px_28px_rgb(10_14_50/.1)] not-first:-mt-[154px] @[560px]:h-[340px] @[560px]:pt-[34px] @[560px]:pr-[30px] @[560px]:pl-7 @[560px]:not-first:-mt-[240px]"
					style={{ background: NOTE[confidence].paper }}
				>
					<Engraving draw={draws[confidence]} />
					<span className="text-[42px] leading-none font-semibold @[560px]:text-[64px] [[data-printed]+&]:text-transparent forced-colors:text-ink">
						{confidence}%<span className="sr-only"> confidence:</span>
					</span>
					<strong className="relative text-[32px] leading-none font-medium @[560px]:text-[44px]">
						{back}{" "}
						<small className="font-sans text-[15px] font-normal tracking-normal">
							USDC
						</small>
					</strong>
				</li>
			))}
		</ol>
	);
}
