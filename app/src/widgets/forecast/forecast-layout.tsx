import type { ReactNode } from "react";
import type { Asset } from "#/features/product-display";
import { Heading } from "@/components/ui/heading";
import { cn } from "@/lib/utils";

export function forecastQuestion(
	assets: readonly Asset[],
	starts: string,
	ends: string,
) {
	const subject = assets.length
		? new Intl.ListFormat("en", { type: "conjunction" }).format(
				assets.map((asset) => asset.symbol),
			)
		: "the prices";
	return `Will ${subject} rise from ${starts} to ${ends}?`;
}

/** Keep the action immediately below the note on small screens. */
export function ForecastColumns({
	main,
	side,
	more,
}: {
	main: ReactNode;
	side: ReactNode;
	more?: ReactNode;
}) {
	return (
		<div className="@container min-w-0">
			<div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-8 @[960px]:grid-cols-[minmax(0,1fr)_380px] @[960px]:grid-rows-[auto_1fr]">
				<div className="grid min-w-0 gap-6">{main}</div>
				<div className="grid min-w-0 gap-6 @[960px]:col-start-2 @[960px]:row-span-2 @[960px]:row-start-1">
					{side}
				</div>
				{more && <div className="grid min-w-0 gap-9">{more}</div>}
			</div>
		</div>
	);
}

export type ForecastStep = [when: string, title: string, detail: string];

export function ForecastSteps({
	title = "What happened",
	steps,
	current = 3,
}: {
	title?: string;
	steps: readonly ForecastStep[];
	current?: number;
}) {
	return (
		<section className="@container grid min-w-0 gap-4">
			<Heading level={3}>{title}</Heading>
			<ol className="grid gap-3.5 @[540px]:grid-cols-3 @[540px]:gap-6">
				{steps.map(([when, label, description], i) => (
					<li
						key={when}
						aria-current={i === current ? "step" : undefined}
						className={cn(
							"grid content-start gap-1 border-t-2 pt-3 wrap-anywhere",
							i < current
								? "border-good"
								: i === current
									? "border-ink"
									: "border-line",
						)}
					>
						<span className="font-heading text-[clamp(20px,3.4cqw,26px)] leading-tight tracking-tight">
							{when}
							{i < current && (
								<span aria-hidden="true" className="text-good">
									{" "}
									✓
								</span>
							)}
						</span>
						<strong>{label}</strong>
						<span className="text-sm text-ink-soft">{description}</span>
					</li>
				))}
			</ol>
		</section>
	);
}
