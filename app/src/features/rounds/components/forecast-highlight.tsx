import type { ComponentProps, ReactNode } from "react";

/** A link to a forecast that paid its buyers extra. */
export function ForecastHighlight({
	link,
	identity,
}: {
	/** The address of the card, and what a usual click does. */
	link: Pick<ComponentProps<"a">, "href" | "onClick">;
	/** Who sold it, and what came back for one copy. */
	identity: ReactNode;
}) {
	return (
		<a
			{...link}
			className="block min-w-0 rounded-[8px] border border-line bg-white px-3.5 py-3 hover:border-ink"
		>
			{identity}
		</a>
	);
}
