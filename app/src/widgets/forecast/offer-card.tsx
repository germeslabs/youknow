import type { ReactNode } from "react";
import { formatExactUsdc } from "#/features/forecast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Countdown } from "@/components/ui/countdown";
import { Heading } from "@/components/ui/heading";

const big =
	"font-heading text-[46px] leading-tight font-medium tracking-tight wrap-anywhere";

export type OfferCardProps = {
	price: bigint;
	copiesLeft: number;
	/** Seconds. Zero when sales are over. */
	salesCloseIn: number;
	/** The data is too old to buy from it. */
	isOld?: boolean;
	/** When the next round opens for sale. */
	nextSale: string;
	/** Another seller with copies for the same hour. */
	alternative?: { seller: string; onOpen: () => void };
	/** What asks an agent to buy it. The site itself takes no money. */
	ask: ReactNode;
};

/** The price of a sealed forecast and the way to buy it, or where else to look. */
export function OfferCard({
	price,
	copiesLeft,
	salesCloseIn,
	isOld = false,
	nextSale,
	alternative,
	ask,
}: OfferCardProps) {
	const isClosed = salesCloseIn <= 0;
	if (isClosed || copiesLeft === 0) {
		const other = isClosed ? undefined : alternative;
		return (
			<Card>
				<div className="grid gap-1">
					<Heading level={3}>
						{isClosed ? "Sales are closed" : "All copies are sold"}
					</Heading>
					<p className="text-ink-soft">
						{other
							? `For the same hour ${other.seller} still has copies.`
							: `The next round opens for sale at ${nextSale}.`}
					</p>
				</div>
				{other ? (
					<Button onClick={other.onOpen}>See {other.seller}’s forecast</Button>
				) : null}
			</Card>
		);
	}
	return (
		<Card>
			<div>
				<p className="text-sm text-ink-soft">One copy, {copiesLeft} left</p>
				<p>
					<strong className={big}>{formatExactUsdc(price)}</strong> USDC
				</p>
			</div>
			{isOld ? (
				<p>This is old data. You can buy again after an update.</p>
			) : (
				<>
					{ask}
					<p className="text-sm text-ink-soft">
						Sales close in <Countdown seconds={salesCloseIn} />. A purchase
						can’t be cancelled.
					</p>
				</>
			)}
		</Card>
	);
}

/** While the hour runs only buyers read the answers, and only through their agents. */
export function RunningCard({
	publicIn,
	starts,
	seller,
	onNext,
}: {
	/** Seconds. */
	publicIn: number;
	starts: string;
	seller: string;
	onNext: () => void;
}) {
	return (
		<Card>
			<div>
				<p className="text-sm text-ink-soft">Public in</p>
				<Countdown className={big} seconds={publicIn} />
			</div>
			<p className="text-ink-soft">
				Sales closed at {starts}. The forecast for the next hour is on sale.
			</p>
			<Button onClick={onNext}>Next forecast from {seller}</Button>
		</Card>
	);
}
