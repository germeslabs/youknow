import type { ReactNode } from "react";
import { Ribbon } from "#/widgets/banknotes/ribbon";
import { Heading } from "@/components/ui/heading";
import { cn } from "@/lib/utils";
import { pageWidth } from "./page-width";

/** The end of a market page: one more reason and the action. */
export function MarketClosing({
	title,
	text,
	action,
}: {
	title: string;
	text: string;
	/** A button. On a phone it is as wide as the page. */
	action: ReactNode;
}) {
	return (
		<section className="bg-field">
			<div
				className={cn(
					pageWidth,
					"flex flex-wrap items-center justify-between gap-x-10 gap-y-[22px] pt-8 pb-[26px] md:pt-11 md:pb-9",
				)}
			>
				<div>
					<Heading className="text-[27px] md:text-[34px]">{title}</Heading>
					<p className="mt-2">{text}</p>
				</div>
				<div className="max-md:w-full max-md:*:w-full">{action}</div>
			</div>
			<Ribbon />
		</section>
	);
}
