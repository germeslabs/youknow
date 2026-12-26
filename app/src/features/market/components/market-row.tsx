import NextLink from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const rowLink =
	"after:absolute after:inset-0 after:rounded-[6px] hover:after:bg-ink/5 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-blue";

/** One figure of a row. Under the title on a phone, a column of its own on a computer. */
export function RowFact({
	value,
	children,
	className,
}: {
	value: ReactNode;
	children?: ReactNode;
	className?: string;
}) {
	return (
		<span className={cn("md:w-[132px] md:shrink-0", className)}>
			<strong className="font-semibold text-ink md:block md:text-base">
				{value}
			</strong>{" "}
			{children}
		</span>
	);
}

/**
 * The frame of every row of the market. The whole row can be pressed, but it has one link, so the keyboard and a
 * screen reader meet it once.
 */
export function MarketRow({
	avatar,
	title,
	description,
	href,
	facts,
	end,
}: {
	avatar?: ReactNode;
	title: ReactNode;
	description: ReactNode;
	/** Leave out when the link is in `end`. */
	href?: string;
	facts?: ReactNode;
	end: ReactNode;
}) {
	return (
		<li className="relative flex min-h-[72px] min-w-0 items-center gap-3 border-b border-line py-3 md:gap-3.5">
			{avatar}
			<div className="min-w-0 flex-1 md:flex md:items-center md:gap-4">
				<div className="min-w-0 md:flex-1">
					<p className="font-semibold wrap-break-word">
						{href ? (
							<NextLink href={href} className={rowLink}>
								{title}
							</NextLink>
						) : (
							title
						)}
					</p>
					{/* The names say enough on a phone, and without the pictures they stay on one line. */}
					<p className="text-sm text-ink-soft wrap-break-word max-md:[&_[role=img]]:hidden">
						{description}
					</p>
				</div>
				{facts ? (
					<div className="flex min-w-0 flex-wrap gap-x-3 text-sm text-ink-soft md:contents">
						{facts}
					</div>
				) : null}
			</div>
			<div className="max-w-[42%] shrink-0 text-right wrap-anywhere md:w-44">
				{end}
			</div>
		</li>
	);
}
