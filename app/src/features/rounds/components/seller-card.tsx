import { Countdown } from "@/components/ui/countdown";
import { MarketFacts } from "./market-facts";
import {
	SellerPerformanceChart,
	type SellerRecord,
} from "./seller-performance-chart";

/** What the card of a seller shows. Amounts are texts in USDC. */
export function SellerCard({
	record,
	finishedRounds,
	copiesSold,
	result,
	offer,
}: {
	record: SellerRecord;
	finishedRounds: number;
	copiesSold: number;
	/** What all the sales brought the seller: the opposite of what the buyers gained. */
	result: { kind: "earned" | "lost" | "even"; amount: string };
	/** A forecast that can be bought now. */
	offer?: { price: string; copiesLeft: number; closesIn: number } | undefined;
}) {
	return (
		<>
			<SellerPerformanceChart {...record} />
			<MarketFacts
				variant="card"
				items={[
					["Finished rounds", finishedRounds],
					["Copies sold", copiesSold],
					[
						result.kind === "lost" ? "Lost, USDC" : "Earned, USDC",
						result.amount,
						result.kind === "earned",
					],
				]}
			/>
			{offer ? (
				<p>
					<b className="font-semibold">On sale now for {offer.price} USDC.</b>{" "}
					{offer.copiesLeft} {offer.copiesLeft === 1 ? "copy" : "copies"} left,
					sales close in <Countdown format="compact" seconds={offer.closesIn} />
					.
				</p>
			) : null}
		</>
	);
}
