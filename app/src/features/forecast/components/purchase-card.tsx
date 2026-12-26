import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Countdown } from "@/components/ui/countdown";
import { KeyValueList } from "@/components/ui/key-value-list";
import { SectionHeader } from "@/components/ui/section-header";
import { formatExactUsdc } from "../domain/money";

export type PurchaseCardProps = {
	price: bigint;
	/** Times as the page shows them, such as "14:00". */
	starts: string;
	ends: string;
	copiesLeft: number;
	/** Seconds until sales close. */
	salesCloseIn: number;
	/** What the wallet can spend, without payments on their way. Null without a wallet. */
	balance: bigint | null;
	/**
	 * `paying`: a payment for this forecast is on its way, so there is no second one.
	 * `notForSale`: the server cannot deliver it. `oldData`: the page is behind the chain.
	 */
	blocked?: "paying" | "notForSale" | "oldData";
	/** Another seller of the same round. */
	alternative?: { seller: string; price: bigint; onOpen: () => void };
	onBuy: () => void;
	onGetUsdc: () => void;
	onMarket: () => void;
};

const unavailable = {
	soldOut: "All copies are sold",
	closed: "Sales are closed",
	notForSale: "This forecast is not for sale",
};

/** The offer next to a sealed forecast. It is one of: buy, get money first, wait, or go to another seller. */
export function PurchaseCard({
	price,
	starts,
	ends,
	copiesLeft,
	salesCloseIn,
	balance,
	blocked,
	alternative,
	onBuy,
	onGetUsdc,
	onMarket,
}: PurchaseCardProps) {
	const amount = `${formatExactUsdc(price)} USDC`;
	const reason =
		blocked === "notForSale"
			? "notForSale"
			: salesCloseIn <= 0
				? "closed"
				: copiesLeft <= 0
					? "soldOut"
					: null;

	if (blocked === "paying")
		return (
			<Card>
				<Alert live title="Your payment is on its way">
					We asked for one copy for {amount}. You don’t need to pay again.
				</Alert>
			</Card>
		);
	if (blocked === "oldData")
		return (
			<Card>
				<Alert tone="warning" live title="This page shows old data">
					We can’t check this forecast now, so you can’t buy it yet. Try again
					in a minute.
				</Alert>
			</Card>
		);
	if (reason) {
		const other = reason === "closed" ? undefined : alternative;
		return (
			<Card>
				<SectionHeader
					level={3}
					title={unavailable[reason]}
					description={
						other
							? `For the same round you can still buy from ${other.seller}.`
							: "The market shows what is on sale now."
					}
				/>
				{other ? (
					<Button onClick={other.onOpen}>
						See {other.seller}’s forecast, {formatExactUsdc(other.price)} USDC
					</Button>
				) : (
					<Button onClick={onMarket}>Back to the market</Button>
				)}
			</Card>
		);
	}
	const isPoor = balance !== null && balance < price;
	return (
		<Card>
			{isPoor ? (
				<SectionHeader
					level={3}
					title={`You need ${amount}`}
					description={`You have ${formatExactUsdc(balance)}. Test USDC is free.`}
				/>
			) : null}
			<KeyValueList
				items={[
					{ label: "Price", value: amount },
					{ label: "Opens", value: starts },
					{ label: "Result", value: `after ${ends}` },
					{ label: "Copies left", value: copiesLeft },
				]}
			/>
			{isPoor ? (
				<Button onClick={onGetUsdc}>Get test USDC</Button>
			) : (
				<Button onClick={onBuy}>
					{balance === null
						? `Log in and buy for ${amount}`
						: `Buy for ${amount}`}
				</Button>
			)}
			<p className="text-sm text-ink-soft">
				Sales close in <Countdown seconds={salesCloseIn} />. You can’t cancel
				after buying.
			</p>
		</Card>
	);
}
