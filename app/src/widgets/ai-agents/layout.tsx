import type { ReactNode } from "react";
import { Heading } from "@/components/ui/heading";
import { cn } from "@/lib/utils";

/** A title on the left and a sentence about it on the right. */
export function Lead({
	level,
	number,
	title,
	children,
}: {
	level: 1 | 2 | 3;
	number?: number;
	title: string;
	children: ReactNode;
}) {
	return (
		<div className="grid min-w-0 gap-x-10 gap-y-2 md:grid-cols-[7fr_5fr] md:items-end">
			{number ? (
				<Heading
					level={level}
					className="flex items-center gap-3.5 text-2xl leading-[1.15] md:text-[30px]"
				>
					<span className="grid size-[38px] shrink-0 place-content-center rounded-full bg-ink text-[19px] text-white">
						{number}
					</span>{" "}
					{title}
				</Heading>
			) : (
				<Heading level={level} size="lg" tabIndex={-1}>
					{title}
				</Heading>
			)}
			<p className="text-ink-soft md:text-[17px]">{children}</p>
		</div>
	);
}

/** Three short facts next to each other, under each other on a phone. */
export function Columns({
	items,
}: {
	items: readonly {
		time?: string;
		title: string;
		text: ReactNode;
		current?: boolean;
	}[];
}) {
	return (
		<ol className="grid min-w-0 gap-3.5 md:grid-cols-3 md:gap-6">
			{items.map(({ time, title, text, current }) => (
				<li
					key={title}
					className={cn(
						"grid min-w-0 content-start gap-1 border-t-2 pt-3",
						current ? "border-ink" : "border-line",
					)}
				>
					{time ? (
						<span className="font-heading text-[26px] leading-[1.1] font-medium tracking-[-.028em]">
							{time}
						</span>
					) : null}
					<strong className="font-semibold">{title}</strong>
					<span className="text-sm text-ink-soft">{text}</span>
				</li>
			))}
		</ol>
	);
}
