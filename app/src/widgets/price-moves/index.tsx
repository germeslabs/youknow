"use client";

import { type PointerEvent, useState } from "react";
import { type Asset, AssetIcon } from "#/features/product-display";
import { SectionHeader } from "@/components/ui/section-header";
import { changeOf, formatPrice, type PriceHour, priceLine } from "./price-line";

export type CoinPrices = {
	asset: Asset;
	/** The oldest first. */
	hours: readonly PriceHour[];
};

function Change({ percent }: { percent: number | null }) {
	if (percent === null) return "No price";
	const text = Math.abs(percent).toFixed(1);
	if (Number(text) === 0) return "0.0%";
	return (
		<>
			<span aria-hidden="true">{percent > 0 ? "↑" : "↓"}</span>
			<span className="sr-only">{percent > 0 ? "up" : "down"}</span> {text}%
		</>
	);
}

function prices({ start, end }: PriceHour) {
	if (start === null) return "no start price";
	return end === null
		? `${formatPrice(start)}, no end price`
		: `${formatPrice(start)} to ${formatPrice(end)}`;
}

function Chart({ hours, chosen }: CoinPrices & { chosen: number | null }) {
	const { points, line, wash, end } = priceLine(hours);
	const hour = chosen === null ? undefined : hours[chosen];
	const width = 100 / hours.length;
	const around =
		chosen === null ? [] : points.slice(chosen, chosen + 2).filter((p) => p);
	// The details go where the line is not.
	const isLineHigh =
		around.reduce((sum, point) => sum + (point?.y ?? 0), 0) <
		50 * around.length;
	return (
		<div aria-hidden="true" className="relative h-[120px] border-b border-line">
			{hour && chosen !== null ? (
				<span
					className="absolute inset-y-0 border-x border-ink/40 bg-ink/5"
					style={{ left: `${chosen * width}%`, width: `${width}%` }}
				/>
			) : null}
			<svg
				aria-hidden="true"
				viewBox="0 0 100 100"
				preserveAspectRatio="none"
				className="absolute inset-0 size-full overflow-visible"
			>
				<path d={wash} className="fill-brand-blue/10" />
				<path
					d={line}
					fill="none"
					strokeWidth="2"
					strokeLinejoin="round"
					strokeLinecap="round"
					vectorEffect="non-scaling-stroke"
					className="stroke-brand-blue"
				/>
			</svg>
			{[...around, end].map((point, index) =>
				point ? (
					<span
						// The same place can have two dots, one of the hour and one of the end.
						// biome-ignore lint/suspicious/noArrayIndexKey: the dots have no other identity
						key={index}
						className="absolute size-2 -translate-1/2 rounded-full bg-brand-blue ring-2 ring-ground"
						style={{ left: `${point.x}%`, top: `${point.y}%` }}
					/>
				) : null,
			)}
			{hour && chosen !== null ? (
				<span
					data-slot="price-details"
					className={`pointer-events-none absolute z-1 grid w-36 -translate-x-1/2 rounded-[6px] border border-line bg-white px-2.5 py-1.5 text-center text-xs leading-snug text-ink-soft shadow-sm ${isLineHigh ? "bottom-1.5" : "top-1.5"}`}
					style={{
						left: `clamp(72px, ${(chosen + 0.5) * width}%, calc(100% - 72px))`,
					}}
				>
					<strong className="text-sm font-semibold text-ink">
						<Change percent={changeOf(hour.start, hour.end)} />
					</strong>
					<span>{hour.time}</span>
					<span>{prices(hour)}</span>
				</span>
			) : null}
		</div>
	);
}

function CoinPanel({ asset, hours }: CoinPrices) {
	const [chosen, setChosen] = useState<number | null>(null);
	const { last, change } = priceLine(hours);
	function choose(event: PointerEvent<HTMLElement>) {
		const { left, width } = event.currentTarget.getBoundingClientRect();
		const place = Math.floor(((event.clientX - left) / width) * hours.length);
		setChosen(Math.min(hours.length - 1, Math.max(0, place)));
	}
	return (
		<div className="grid min-w-0 gap-2.5">
			<div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
				<span className="flex items-center gap-1.5 font-semibold">
					<AssetIcon asset={asset} decorative className="size-4 text-ink" />
					{asset.symbol}
				</span>
				<span className="text-sm text-ink-soft">
					<strong className="mr-1.5 font-heading text-[21px] font-medium text-ink">
						{last === null ? "No price" : formatPrice(last)}
					</strong>
					{change === null ? null : (
						<>
							<Change percent={change} /> in {hours.length} hours
						</>
					)}
				</span>
			</div>
			{/* The table has every number, so the pointer only brings them closer and the keyboard needs no stop here. */}
			<div
				className="grid gap-1.5"
				onPointerDown={choose}
				onPointerMove={choose}
				onPointerLeave={(event) => {
					// A finger leaves with every tap. The details stay until the next one.
					if (event.pointerType !== "touch") setChosen(null);
				}}
				onPointerCancel={() => setChosen(null)}
			>
				<Chart asset={asset} hours={hours} chosen={chosen} />
				<table className="w-full table-fixed text-center text-[13px] leading-snug md:text-sm">
					<caption className="sr-only">
						{asset.symbol}, price change in each hour
					</caption>
					<thead>
						<tr>
							{hours.map(({ time }) => (
								<th
									key={time}
									scope="col"
									className="text-xs font-normal text-ink-soft md:text-[13px]"
								>
									{time}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						<tr>
							{hours.map((hour) => (
								<td key={hour.time} className="font-medium">
									<Change percent={changeOf(hour.start, hour.end)} />
									<span className="sr-only">, {prices(hour)}</span>
								</td>
							))}
						</tr>
					</tbody>
				</table>
			</div>
		</div>
	);
}

/** What the prices did in the last hours, one small chart for each coin. */
export function PriceMoves({
	coins,
	level = 2,
}: {
	coins: readonly CoinPrices[];
	level?: 2 | 3;
}) {
	const hours = Math.max(0, ...coins.map((coin) => coin.hours.length));
	if (hours === 0) return null;
	return (
		<section className="@container grid min-w-0 gap-4">
			<SectionHeader
				level={level}
				title="How the prices moved"
				description={`Pyth prices, the last ${hours} hours.`}
			/>
			<div className="grid min-w-0 gap-x-8 gap-y-7 @[560px]:grid-cols-2">
				{coins.map((coin) => (
					<CoinPanel key={coin.asset.symbol} {...coin} />
				))}
			</div>
		</section>
	);
}
