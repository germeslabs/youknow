"use client";

import { useState } from "react";
import {
	DealRow,
	type DealState,
	exactAmount,
	LoadMoreButton,
	resultAmounts,
} from "#/features/market";
import { type Asset, AssetPair } from "#/features/product-display";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { DisplayText } from "@/components/ui/display-text";
import { SectionHeader } from "@/components/ui/section-header";
import { sellerCells } from "./cells";

export type Deal = {
	id: string;
	/** A bought forecast of somebody, or a forecast of this wallet. */
	kind: "bought" | "sold";
	seller: string;
	assets: readonly Asset[];
	time: string;
	state: DealState;
	href: string;
};

type FinishedDeal = Deal & { state: Extract<DealState, { kind: "finished" }> };

const ROWS = 6;
const line = "min-w-0 border-t-[1.5px] border-ink";

const shows = {
	all: { label: "All", fits: () => true },
	more: {
		label: "Got more",
		fits: ({ kind, state }: FinishedDeal) =>
			kind === "bought" && state.back > state.paid,
	},
	paid: {
		label: "Paid",
		fits: ({ kind, state }: FinishedDeal) =>
			kind === "bought" && state.back < state.paid,
	},
	sold: {
		label: "My forecasts",
		fits: ({ kind }: FinishedDeal) => kind === "sold",
	},
};
type Show = keyof typeof shows;

function isFinished(deal: Deal): deal is FinishedDeal {
	return deal.state.kind === "finished";
}

function row(deal: Deal) {
	const { avatar, seller } = sellerCells(deal.seller);
	return (
		<DealRow
			key={deal.id}
			avatar={avatar}
			title={deal.kind === "sold" ? "Your forecast" : seller}
			coins={<AssetPair assets={deal.assets} />}
			detail={deal.time}
			state={deal.state}
			isDeposit={deal.kind === "sold"}
			href={deal.href}
		/>
	);
}

function Total({ deals }: { deals: readonly FinishedDeal[] }) {
	const paid = deals.reduce((sum, { state }) => sum + state.paid, 0n);
	const got = deals.reduce((sum, { state }) => sum + state.back, 0n);
	const { back, result, sign } = resultAmounts(paid, got);
	return (
		<Card>
			<div>
				<p className="text-sm text-ink-soft">
					{sign < 0 ? "You spent" : "You made"}
				</p>
				<DisplayText size="lg" tone={sign > 0 ? "good" : "default"}>
					{result.replace(/^[+−]/, "")} USDC
				</DisplayText>
				<p className="text-sm text-ink-soft">
					{back} back of {exactAmount(paid)}, {deals.length} finished{" "}
					{deals.length === 1 ? "deal" : "deals"}
				</p>
			</div>
		</Card>
	);
}

/** Active deals first, then what came back. */
export function MyDeals({ deals }: { deals: readonly Deal[] }) {
	const [show, setShow] = useState<Show>("all");
	const [all, setAll] = useState(false);
	const active = deals.filter((deal) => !isFinished(deal));
	const history = deals.filter(isFinished);
	const shown = history.filter(shows[show].fits);
	const rows = all ? shown : shown.slice(0, ROWS);
	return (
		<div className="grid min-w-0 gap-7">
			<div className="grid min-w-0 gap-7 md:grid-cols-[minmax(0,1fr)_340px] md:items-start md:gap-12">
				<section className="grid min-w-0 gap-2">
					<SectionHeader level={3} title="Active" />
					{active.length > 0 ? (
						<ul aria-label="Active deals" className={line}>
							{active.map(row)}
						</ul>
					) : (
						<p className="text-ink-soft">No active deals.</p>
					)}
				</section>
				{history.length > 0 ? <Total deals={history} /> : null}
			</div>
			<section className="grid min-w-0 gap-3">
				<SectionHeader level={3} title="History" />
				{history.length > 0 ? (
					<>
						<fieldset aria-label="Show" className="flex flex-wrap gap-2">
							{(Object.keys(shows) as Show[]).map((key) => {
								const count = history.filter(shows[key].fits).length;
								return count > 0 ? (
									<Chip
										key={key}
										pressed={key === show}
										onClick={() => {
											setShow(key);
											setAll(false);
										}}
									>
										{shows[key].label}{" "}
										<span className="font-normal text-ink-soft">{count}</span>
									</Chip>
								) : null;
							})}
						</fieldset>
						<ul aria-label="Finished deals" className={line}>
							{rows.map(row)}
						</ul>
						{rows.length < shown.length ? (
							<LoadMoreButton
								next={shown.length - rows.length}
								onLoadMore={() => setAll(true)}
							/>
						) : null}
					</>
				) : (
					<p className="text-ink-soft">
						Finished deals will be here, with what came back.
					</p>
				)}
			</section>
		</div>
	);
}
