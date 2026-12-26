import type { ReactNode } from "react";
import { Heading } from "@/components/ui/heading";
import { pageWidth } from "./page-width";

/** The headline and the main number of a market page, below the sticky header. */
export function MarketHero({
	title,
	text,
	size,
	children,
}: {
	title: string;
	text: string;
	/** As large as the headline of the start page. */
	size?: "headline";
	children?: ReactNode;
}) {
	return (
		// It overlaps the header by a pixel: at a fractional scale the page would show through.
		<section className="-mt-px bg-field pt-[19px] pb-[26px] md:pt-[31px] md:pb-10">
			<div className={pageWidth}>
				<div className="mb-6 max-w-[900px] md:mb-[34px]">
					<Heading
						level={1}
						{...(size
							? { size }
							: {
									className: "leading-[1.08] md:text-[clamp(31px,4.2vw,54px)]",
								})}
					>
						{title}
					</Heading>
					<p className="mt-2 text-base md:mt-3 md:text-[17px]">{text}</p>
				</div>
				{children}
			</div>
		</section>
	);
}
