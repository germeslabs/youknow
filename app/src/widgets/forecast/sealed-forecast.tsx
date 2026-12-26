import { formatUsdc, returnLimits } from "#/features/forecast";
import { Banknote } from "#/widgets/banknotes";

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
}: {
	/** The seller. The rosette is drawn from it. */
	address: string;
	/** For example "Round 14". */
	label: string;
	/** What happens next, for example "Opens at 14:00". */
	opens: string;
	price: bigint;
	/** For the seller's own page: how many copies are sold. */
	copies?: { sold: number; total: number };
}) {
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
