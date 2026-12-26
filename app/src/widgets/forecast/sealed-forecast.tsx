import type { Asset } from "#/features/product-display";
import { LargeBanknote, type NoteCoupon } from "#/widgets/banknotes";

/** A forecast before it is opened. It has no props for the answer or the level, so neither can reach the page. */
export function SealedForecast({
	address,
	assets,
	coupon,
}: {
	/** The seller. The rosette is drawn from it. */
	address: string;
	assets: readonly Asset[];
	/** What happens next, for example "Opens at" and "14:00". */
	coupon: NoteCoupon;
}) {
	return (
		<LargeBanknote
			state="sealed"
			address={address}
			assets={assets}
			coupons={[coupon]}
		/>
	);
}
