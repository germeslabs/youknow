"use client";

import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type MarketView = "sale" | "running" | "finished";

const views = [
	{ value: "sale", label: "On sale" },
	{ value: "running", label: "Running" },
	{ value: "finished", label: "Finished" },
] as const satisfies readonly { value: MarketView; label: string }[];

/** The three states of a round. Next to the title on a computer, above it on a phone. */
export function MarketTabs({
	value,
	onValueChange,
	heading,
	children,
}: {
	value: MarketView;
	onValueChange: (view: MarketView) => void;
	heading: ReactNode;
	/** The chosen view. */
	children: ReactNode;
}) {
	return (
		<Tabs
			value={value}
			onValueChange={(next) => {
				const view = views.find((item) => item.value === next);
				if (view) onValueChange(view.value);
			}}
			className="gap-6"
		>
			<div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_340px] md:items-center md:gap-8">
				<TabsList aria-label="Rounds" className="md:order-1">
					{views.map((view) => (
						<TabsTrigger key={view.value} value={view.value}>
							{view.label}
						</TabsTrigger>
					))}
				</TabsList>
				<div className="min-w-0">{heading}</div>
			</div>
			{views.map((view) => (
				<TabsContent key={view.value} value={view.value}>
					{view.value === value ? children : null}
				</TabsContent>
			))}
		</Tabs>
	);
}
