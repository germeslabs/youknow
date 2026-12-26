"use client";

import type { ReactNode } from "react";
import {
	compareOffers,
	countRounds,
	exactAmount,
	percentRight,
	RoundCountdown,
	type SellerRecord,
	SellerStats,
	TestWalletBadge,
} from "#/features/market";
import { AddressDisplay } from "#/features/product-display";
import { SellerAvatar } from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/state";
import type { MarketRound } from "./market-board";
import { EveryHour, SellerHistory, type SellerResult } from "./seller-results";
import { useReached } from "./use-reached";

export type { SellerResult } from "./seller-results";
export type SellerOffer = {
	round: MarketRound;
	price: bigint;
	copiesLeft: number;
	href: string;
};
type OtherOffer = Omit<SellerOffer, "round"> & {
	address: string;
	name?: string;
	record?: SellerRecord;
};

function OfferCard({
	offer,
	isOld,
	connect,
}: {
	offer: SellerOffer;
	isOld: boolean;
	connect?: ReactNode;
}) {
	const { round, price, copiesLeft, href } = offer;
	const isClosed = useReached(round.salesCloseAt);
	const canBuy = !isClosed && copiesLeft > 0 && !isOld;
	const coins = new Intl.ListFormat("en-GB").format(
		round.assets.map((asset) => asset.symbol),
	);
	return (
		<Card asChild>
			<section>
				<div>
					<p className="text-sm text-ink-soft">Next forecast, {round.time}</p>
					<p>
						<strong className="font-heading text-[46px] leading-tight font-medium tracking-tight wrap-anywhere">
							{exactAmount(price)}
						</strong>{" "}
						USDC
					</p>
				</div>
				<p className="text-ink-soft">
					{isClosed ? (
						"Sales are closed."
					) : copiesLeft === 0 ? (
						"All copies are sold."
					) : (
						<>
							Will {coins}{" "}
							{round.benchmark ? `do better than ${round.benchmark}` : "rise"}{" "}
							in this hour? {copiesLeft} {copiesLeft === 1 ? "copy" : "copies"}{" "}
							left, sales close in <RoundCountdown until={round.salesCloseAt} />
							.
						</>
					)}
				</p>
				{isOld && (
					<p className="text-sm">
						This is old data. You can buy again after an update.
					</p>
				)}
				<Button
					asChild
					variant={canBuy ? "primary" : "secondary"}
					className="h-auto py-2 text-center"
				>
					<a href={href}>See the forecast, {exactAmount(price)} USDC</a>
				</Button>
				{connect}
			</section>
		</Card>
	);
}

/** The share of right calls never stands without the number of rounds. */
function recordText(record: SellerRecord) {
	if (record.rounds === 0) return "New, no results yet";
	const percent = percentRight(record);
	const right = percent === null ? "No calls" : `${percent}% right`;
	const hidden = record.neverOpened
		? `, ${record.neverOpened} never opened`
		: "";
	return `${right} in ${countRounds(record.rounds)}${hidden}`;
}

function Others({
	time,
	offers,
}: {
	time: string;
	offers: readonly OtherOffer[];
}) {
	return (
		<section className="grid min-w-0 gap-2">
			<SectionHeader level={3} title={`Others for ${time}`} />
			<ul className="border-t border-ink">
				{offers
					.toSorted(compareOffers())
					.map(({ address, name, record, price, copiesLeft, href }) => (
						<li key={address} className="border-b border-line">
							<a
								className="flex min-h-[72px] items-center gap-3.5 py-3 hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue"
								href={href}
							>
								<span className="flex" aria-hidden="true">
									<SellerAvatar address={address} />
								</span>
								<span className="min-w-0 flex-1 wrap-anywhere">
									<strong className="block font-semibold">
										{name ?? <AddressDisplay address={address} compact />}{" "}
										<TestWalletBadge record={record} />
									</strong>
									{record && (
										<small className="text-sm text-ink-soft">
											{recordText(record)}
										</small>
									)}
								</span>
								<span className="text-right">
									<strong className="block font-semibold">
										{exactAmount(price)} USDC
									</strong>
									<small className="text-sm text-ink-soft">
										{copiesLeft} left
									</small>
								</span>
							</a>
						</li>
					))}
			</ul>
		</section>
	);
}

export function SellerPage({
	address,
	name,
	description,
	level,
	record,
	offer,
	others,
	results,
	isOld = false,
	connect,
	sellersHref,
}: {
	address: string;
	name?: string;
	description?: string;
	level?: 1 | 2;
	record?: SellerRecord;
	offer?: SellerOffer;
	others?: readonly OtherOffer[];
	/** Latest first. Only together with the record. */
	results?: readonly SellerResult[];
	isOld?: boolean;
	/** A button for those who have no agent yet. */
	connect?: ReactNode;
	sellersHref?: string;
}) {
	const title = name ?? `${address.slice(0, 6)}…${address.slice(-4)}`;
	return (
		<div className="grid min-w-0 gap-8">
			<div className="grid min-w-0 justify-items-start gap-5">
				{sellersHref && (
					<a
						href={sellersHref}
						className="underline underline-offset-4 focus-visible:outline-brand-blue"
					>
						← All sellers
					</a>
				)}
				<div className="flex min-w-0 items-center gap-5">
					<span aria-hidden="true" className="flex">
						<SellerAvatar address={address} size={72} />
					</span>
					<PageHeader
						level={level}
						title={
							<>
								{title} <TestWalletBadge record={record} />
							</>
						}
						description={
							<>
								{description ?? <AddressDisplay address={address} />}
								{record?.rounds
									? ` ${countRounds(record.rounds)}, ${record.neverOpened ? `${record.neverOpened} never opened` : "every forecast was opened"}.`
									: null}
								{record?.testWallet
									? " This is our own test wallet, its forecasts are random numbers."
									: null}
							</>
						}
					/>
				</div>
			</div>
			<div className="grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12">
				{results ? (
					<SellerHistory name={title} results={results} />
				) : record ? (
					<SellerStats record={record} />
				) : null}
				<aside className="grid min-w-0 gap-7 lg:col-start-2">
					{offer ? (
						<OfferCard offer={offer} isOld={isOld} connect={connect} />
					) : (
						<EmptyState title="Nothing on sale now" level={3}>
							Look for other sellers on the market.
						</EmptyState>
					)}
					{offer && others?.length ? (
						<Others time={offer.round.time} offers={others} />
					) : null}
				</aside>
			</div>
			{results?.length ? <EveryHour results={results} name={title} /> : null}
		</div>
	);
}
