import type { ReactNode } from "react";
import { exactAmount } from "../domain/amounts";
import type { SellerRecord } from "../domain/records";
import { MarketRow, RowFact } from "./market-row";
import { RecordFacts } from "./record-facts";
import { signedPercent } from "./seller-stats";
import { TestWalletBadge } from "./test-wallet-badge";

/** One seller of the list. Without a record the row says what is on sale and nothing about the past. */
export function SellerRow({
	avatar,
	seller,
	offer,
	record,
	href,
}: {
	avatar: ReactNode;
	seller: ReactNode;
	/** What this seller has on sale now. */
	offer?: { coins: ReactNode; price: bigint };
	record?: SellerRecord;
	href: string;
}) {
	const price = offer && `${exactAmount(offer.price)} USDC`;
	return (
		<MarketRow
			avatar={avatar}
			href={href}
			title={
				<>
					{seller} <TestWalletBadge record={record} />
				</>
			}
			description={offer ? offer.coins : "Nothing on sale now"}
			facts={
				record ? (
					<>
						<RecordFacts record={record} />
						{/* An empty column keeps the others in line. */}
						<RowFact value={price} className="max-md:hidden">
							{price ? "on sale now" : null}
						</RowFact>
					</>
				) : null
			}
			end={
				record && record.rounds > 0 ? (
					<>
						<strong className="block text-[17px] font-semibold">
							{signedPercent(record.averageScore)}
						</strong>
						<span className="text-sm text-ink-soft">average score</span>
					</>
				) : price && !record ? (
					<>
						<strong className="block text-[17px] font-semibold">{price}</strong>
						<span className="text-sm text-ink-soft">on sale now</span>
					</>
				) : null
			}
		/>
	);
}
