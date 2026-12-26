import type { ReactNode } from "react";
import { SectionHeader } from "@/components/ui/section-header";

/** A part of the page of sellers, with a title like on the start page. */
export function Section({
	title,
	text,
	children,
}: {
	title: string;
	text: string;
	children: ReactNode;
}) {
	return (
		<section className="min-w-0">
			<SectionHeader
				layout="split"
				className="mb-6 md:mb-11"
				title={title}
				description={text}
			/>
			{children}
		</section>
	);
}
