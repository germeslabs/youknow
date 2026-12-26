"use client";

import { useState } from "react";
import {
	type DealOutcome,
	DealRow,
	exactAmount,
	LoadMoreButton,
	RoundCountdown,
	SellerProfile,
	type SellerRecord,
} from "#/features/market";
import {
	AddressDisplay,
	type Asset,
	AssetPair,
} from "#/features/product-display";
import { SellerAvatar } from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/state";
import type { MarketRound } from "./market-board";
import { useReached } from "./use-reached";

export type SellerOffer = {
	round: MarketRound;
	price: bigint;
	copiesLeft: number;
	href: string;
};

export type SellerResult = {
	id: string;
	assets: readonly Asset[];
	time: string;
	price: bigint;
	back: bigint;
	outcome: DealOutcome;
	href: string;
};

const ROWS = 6;

function OfferCard({ offer, isOld }: { offer: SellerOffer; isOld: boolean }) {
	const { round, price, copiesLeft, href } = offer;
	const isClosed = useReached(round.salesCloseAt);
	const canBuy = !isClosed && copiesLeft > 0 && !isOld;
	return (
		<Card asChild>
			<section>
				<SectionHeader
					level={3}
					title={
						isClosed
							? "Sales are closed"
							: copiesLeft === 0
								? "All copies are sold"
								: "On sale now"
					}
					description={
						<>
							<AssetPair assets={round.assets} />, {round.time}.
							{isClosed || copiesLeft === 0 ? null : (
								<>
									{" "}
									{copiesLeft} {copiesLeft === 1 ? "copy" : "copies"} left,
									sales close in <RoundCountdown until={round.salesCloseAt} />.
								</>
							)}
						</>
					}
				/>
				{isOld ? (
					<p className="text-sm">
						This is old data. You can buy again after an update.
					</p>
				) : null}
				<Button
					asChild
					variant={canBuy ? "primary" : "secondary"}
					className="h-auto py-2 text-center"
				>
					<a href={href}>See the forecast, {exactAmount(price)} USDC</a>
				</Button>
			</section>
		</Card>
	);
}

/**
 * Everything about one seller. The record and the results are shown only when they are passed: without them the
 * page is the seller and the offer, and says nothing about a missing past.
 */
export function SellerPage({
	address,
	level,
	record,
	offer,
	results,
	isOld = false,
}: {
	address: string;
	level?: 1 | 2;
	record?: SellerRecord;
	offer?: SellerOffer;
	/** The latest first. An empty list means a seller without finished rounds. */
	results?: readonly SellerResult[];
	isOld?: boolean;
}) {
	const [all, setAll] = useState(false);
	const rows = all ? results : results?.slice(0, ROWS);
	return (
		<div className="grid min-w-0 gap-7">
			<div className="grid min-w-0 gap-7 md:grid-cols-[minmax(0,1fr)_340px] md:items-start md:gap-12">
				<SellerProfile
					level={level}
					avatar={
						<span aria-hidden="true" className="flex shrink-0">
							<SellerAvatar address={address} size={72} />
						</span>
					}
					title={`${address.slice(0, 6)}…${address.slice(-4)}`}
					address={<AddressDisplay address={address} />}
					record={record}
				/>
				{offer ? (
					<OfferCard offer={offer} isOld={isOld} />
				) : (
					<EmptyState title="Nothing on sale now" level={3}>
						Look for other sellers on the market.
					</EmptyState>
				)}
			</div>
			{rows && results ? (
				<section className="grid min-w-0 gap-2">
					<SectionHeader
						level={3}
						title="All results"
						action="what a buyer won or paid"
					/>
					{results.length === 0 ? (
						<p className="border-t-[1.5px] border-ink pt-4 text-ink-soft">
							This seller has no finished rounds yet.
						</p>
					) : (
						<ul
							aria-label="Results of the seller"
							className="border-t-[1.5px] border-ink"
						>
							{rows.map((result) => (
								<DealRow
									key={result.id}
									title={result.time}
									coins={<AssetPair assets={result.assets} />}
									state={{
										kind: "finished",
										outcome: result.outcome,
										paid: result.price,
										back: result.back,
									}}
									href={result.href}
								/>
							))}
						</ul>
					)}
					{rows.length < results.length ? (
						<LoadMoreButton
							next={results.length - rows.length}
							onLoadMore={() => setAll(true)}
						/>
					) : null}
				</section>
			) : null}
		</div>
	);
}
