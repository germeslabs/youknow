import { formatUsdc, returnLimits } from "#/features/forecast";
import type { Asset } from "#/features/product-display";
import { Banknote, LargeBanknote, type NoteCoupon } from "#/widgets/banknotes";

/**
 * A forecast before it is opened. It has no props for the answer or the level, so neither can reach the page:
 * the amount on the stub is the same for every forecast with this price.
 */
export function SealedForecast({
	address,
	label,
	opens,
	price,
	copies,
	assets,
	coupon,
}: {
	/** The seller. The rosette is drawn from it. */
	address: string;
	/** For example "Round 14". */
	label: string;
	/** What happens next, for example "Opens at 14:00". */
	opens: string;
	price: bigint;
	assets?: readonly Asset[];
	coupon?: NoteCoupon;
	/** For the seller's own page: how many copies are sold. */
	copies?: { sold: number; total: number };
}) {
	if (assets)
		return (
			<LargeBanknote
				state="sealed"
				address={address}
				assets={assets}
				coupons={[
					coupon ??
						(copies
							? {
									label: "Copies sold",
									value: `${copies.sold} of ${copies.total}`,
								}
							: { label, value: opens }),
				]}
			/>
		);
	const extra = returnLimits(price).afterMiss - price;
	return (
		<Banknote
			state="sealed"
			address={address}
			label={label}
			caption={opens}
			stub={
				copies
					? {
							label: "Copies sold",
							amount: String(copies.sold),
							caption: `of ${copies.total}`,
						}
					: {
							label: "If wrong, up to",
							amount: `+${formatUsdc(extra)}`,
							caption: "from the seller’s deposit",
						}
			}
		/>
	);
}
