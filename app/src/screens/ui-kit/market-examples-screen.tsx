"use client";

import { type MouseEvent, useMemo, useState } from "react";
import { MarketFrame } from "#/screens/market/market-screen";
import { PageContext } from "#/screens/market/page-context";
import type { Navigation, View } from "#/screens/market/view";
import { pageWidth } from "#/widgets/market/page-width";
import { Checkbox } from "@/components/ui/checkbox";
import { Link } from "@/components/ui/link";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { mcpAddress } from "@/lib/site";
import { cn } from "@/lib/utils";
import { forecasts, marketIn, type State, states } from "./market-fixtures";

const start: View = { tab: "deals", card: null, isConnecting: false };

/** Works like `useView`, but remembers the views itself: the address and the history of the browser stay as they are. */
function useLocalView(): Navigation {
	const [views, setViews] = useState([start]);
	return useMemo(() => {
		const view = views.at(-1) ?? start;
		const page: View = { ...start, tab: view.tab };
		return {
			view,
			linkTo: (change: Partial<View>) => {
				const next = { ...page, ...change };
				return {
					href: "/ui-kit/market",
					onClick: (event: MouseEvent) => {
						event.preventDefault();
						const isPage = !next.card && !next.isConnecting;
						setViews(isPage ? [next] : [...views, next]);
						if (isPage) window.scrollTo(0, 0);
					},
				};
			},
			isDeep: () => views.length > 2,
			back: () => setViews(views.slice(0, -1)),
			close: () => setViews([page]),
		};
	}, [views]);
}

/** The live pages with an invented market and a clock that stands still. Nothing here asks the server. */
export function MarketExamplesScreen() {
	const [state, setState] = useState<State>("running");
	const [onlyOurs, setOnlyOurs] = useState(false);
	const navigation = useLocalView();
	const { market, now, prices, isLive } = useMemo(
		() => marketIn(state, { onlyOurs }),
		[state, onlyOurs],
	);
	const page = useMemo(
		() => ({ market, now, prices, navigation }),
		[market, now, prices, navigation],
	);
	return (
		<PageContext value={page}>
			<section
				aria-label="Example"
				className="border-b border-line bg-white py-3 text-sm text-ink"
			>
				<div
					className={cn(
						pageWidth,
						"grid gap-x-8 gap-y-2 *:min-w-0 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center",
					)}
				>
					<p>
						<Link href="/ui-kit">All components</Link>
						<span className="ml-4 text-ink-soft">
							Invented data. The clock stands still.
						</span>
					</p>
					<div className="flex flex-wrap items-center gap-x-6 lg:justify-end">
						<SegmentedControl
							aria-label="State of the market"
							className="w-full max-sm:text-[13px] sm:w-[420px]"
							value={state}
							onValueChange={setState}
							options={states.map((value) => ({
								value,
								label: value.charAt(0).toUpperCase() + value.slice(1),
							}))}
						/>
						<Checkbox
							checked={onlyOurs}
							onChange={({ target }) => setOnlyOurs(target.checked)}
						>
							Only our test agents
						</Checkbox>
					</div>
					{market.entries.size ? (
						<ul
							aria-label="Forecast cards"
							className="flex flex-wrap gap-x-4 lg:col-span-2"
						>
							{forecasts.map(({ label, key }) => (
								<li key={key}>
									<Link
										{...navigation.linkTo({ card: { kind: "forecast", key } })}
									>
										{label}
									</Link>
								</li>
							))}
						</ul>
					) : null}
				</div>
			</section>
			<MarketFrame isLive={isLive} mcpAddress={mcpAddress} />
		</PageContext>
	);
}
