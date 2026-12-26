import type { ReactNode } from "react";
import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import { pageWidth } from "#/widgets/market/page-width";
import { cn } from "@/lib/utils";

/** The end of a page: a drawing and one line about the network. */
export function Ending({
	draw,
	children,
}: {
	/** Every page has its own shape. */
	draw: Draw;
	/** What the numbers of the page count. */
	children?: ReactNode;
}) {
	return (
		<div className="bg-field">
			<div className="relative h-[120px] overflow-hidden md:h-[200px]">
				<Engraving draw={draw} />
			</div>
			<footer className="border-t border-ink/30 text-sm">
				<p className={cn(pageWidth, "py-6")}>
					Base Sepolia test network. All payments use test USDC.{children}
				</p>
			</footer>
		</div>
	);
}
