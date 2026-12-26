import { formatExactUsdc } from "#/features/forecast";
import { Banknote } from "#/widgets/banknotes";

/** More notes than this look the same. */
const MAX_LAYERS = 4;

/** What the seller puts on sale: a stack of sealed notes, one for each copy. */
export function ForecastPreview({
	address,
	price,
	copies,
	opens,
}: {
	/** Null without a wallet. */
	address: string | null;
	price: bigint;
	copies: number;
	opens: string;
}) {
	const layers = Math.min(copies - 1, MAX_LAYERS);
	return (
		<div className="relative isolate pr-5 pb-5">
			{Array.from({ length: layers }, (_, index) => layers - index).map(
				(layer) => (
					<span
						key={layer}
						aria-hidden="true"
						className="absolute rounded-[10px] border border-[#6f76b8] bg-ink"
						style={{
							inset: `${layer * 5}px ${20 - layer * 5}px ${20 - layer * 5}px ${layer * 5}px`,
						}}
					/>
				),
			)}
			<Banknote
				state="sealed"
				address={address ?? "new seller"}
				label={`One copy costs ${formatExactUsdc(price)} USDC`}
				caption={opens}
				stub={{
					label: "You sell",
					amount: String(copies),
					caption: copies === 1 ? "copy" : "copies",
				}}
			/>
		</div>
	);
}
