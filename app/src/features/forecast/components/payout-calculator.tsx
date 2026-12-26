"use client";

import { useState } from "react";
import { DisplayText } from "@/components/ui/display-text";
import { SectionHeader } from "@/components/ui/section-header";
import { ChartLegend, StackedBar } from "@/components/ui/stacked-bar";
import {
	buyerReturn,
	formatExactUsdc,
	formatUsdc,
	returnLimits,
	scoreOf,
} from "../domain/money";
import {
	type ConfidenceLevel,
	ConfidenceSelector,
} from "./confidence-selector";

function caseLabel(right: number, coins: number) {
	if (coins === 1) return right ? "The seller is right" : "The seller is wrong";
	const all = coins === 2 ? "both" : `all ${coins}`;
	if (right === coins) return `Right about ${all}`;
	return right ? `Right about ${right} of ${coins}` : `Wrong about ${all}`;
}

/** What one copy can bring back. It knows the price and the number of coins, nothing about the forecast. */
export function PayoutCalculator({
	price,
	coins,
}: {
	price: bigint;
	coins: number;
}) {
	const [level, setLevel] = useState<ConfidenceLevel>("80");
	const { neverOpened } = returnLimits(price);
	const cases = Array.from({ length: coins + 1 }, (_, wrong) => {
		const right = coins - wrong;
		const calls = Array.from({ length: coins }, (_, index) => ({
			probability: Number(level) * 100,
			endedHigher: index < right,
		}));
		return {
			label: caseLabel(right, coins),
			back: buyerReturn(price, scoreOf(calls)),
		};
	});
	return (
		<section className="grid min-w-0 gap-4">
			<SectionHeader
				title={`What you get back from ${formatExactUsdc(price)} USDC`}
				level={3}
				description="How sure the seller is stays secret until the round starts. Try each case."
			/>
			<ConfidenceSelector value={level} onChange={setLevel} />
			<ul aria-live="polite" className="grid gap-4">
				{cases.map(({ label, back }) => {
					const own = back < price ? back : price;
					return (
						<li key={label} className="grid gap-1.5">
							<div className="flex items-baseline justify-between gap-4">
								<span className="min-w-0">{label}</span>
								<DisplayText size="sm">{formatUsdc(back)}</DisplayText>
							</div>
							<StackedBar
								aria-hidden="true"
								label={label}
								max={Number(neverOpened)}
								segments={[
									{
										label: "Your money",
										value: Number(own),
										valueText: formatUsdc(own),
										fill: "solid",
									},
									{
										label: "From the seller’s deposit",
										value: Number(back - own),
										valueText: formatUsdc(back - own),
										fill: "striped",
									},
								]}
							/>
						</li>
					);
				})}
			</ul>
			<ChartLegend
				items={[
					{ label: "Your money", fill: "solid" },
					{ label: "From the seller’s deposit", fill: "striped" },
				]}
			/>
			<p className="text-sm text-ink-soft">
				If the seller never opens the forecast, you get{" "}
				{formatUsdc(neverOpened)} USDC back.
			</p>
		</section>
	);
}
