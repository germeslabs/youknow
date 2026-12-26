import { cn } from "@/lib/utils";

// Keep decimal strings intact, even below the smallest display unit. The caller turns the units of USDC into a decimal.
function decimal(value: string, signed = false) {
	const magnitude = value.replace(/^[+-]/, "");
	if (!/[1-9]/.test(magnitude)) return magnitude;
	return (value.startsWith("-") ? "−" : signed ? "+" : "") + magnitude;
}

export function CurrencyAmount({
	value,
	currency = "USDC",
	signed = false,
}: {
	value: string;
	currency?: string;
	signed?: boolean;
}) {
	return (
		<span className="font-heading lining-nums tabular-nums wrap-anywhere">
			{decimal(value, signed)}
			{currency && ` ${currency}`}
		</span>
	);
}
export function PriceChange({ percent }: { percent: string }) {
	const change = decimal(percent, true);
	return (
		<span
			className={cn(
				"tabular-nums wrap-anywhere",
				change.startsWith("+") && "text-good",
				change.startsWith("−") && "text-bad",
			)}
		>
			{change}%
		</span>
	);
}
export function AddressDisplay({
	address,
	compact = false,
}: {
	address: string;
	compact?: boolean;
}) {
	return (
		<span className="font-mono wrap-anywhere" title={address}>
			{compact && address.length > 12 ? (
				<>
					<span aria-hidden="true">
						{address.slice(0, 6)}…{address.slice(-4)}
					</span>
					<span className="sr-only">{address}</span>
				</>
			) : (
				address
			)}
		</span>
	);
}
