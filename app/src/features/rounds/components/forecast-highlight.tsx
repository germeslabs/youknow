import type { ComponentProps, ReactNode } from "react";

/** A link to a forecast that paid its buyers extra. */
export function ForecastHighlight({
	link,
	mark,
	seller,
	back,
	price,
}: {
	/** The address of the card, and what a usual click does. */
	link: Pick<ComponentProps<"a">, "href" | "onClick">;
	/** The drawing of the seller. */
	mark?: ReactNode;
	seller: string;
	/** What came back for one copy and what it cost, as text. */
	back: string;
	price: string;
}) {
	return (
		<a
			{...link}
			className="flex min-w-0 items-center gap-3 rounded-lg border border-line bg-white px-3.5 py-3 hover:border-ink"
		>
			{mark}
			<span className="grid min-w-0 wrap-break-word">
				<b className="font-semibold">{seller}</b>
				<small className="text-ink-soft text-[14px]">
					{back} back of {price}
				</small>
			</span>
		</a>
	);
}
