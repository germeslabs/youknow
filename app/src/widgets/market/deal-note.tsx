import type { ReactNode } from "react";
import {
	GuillocheRosette,
	type Paper,
	Rim,
} from "#/widgets/banknotes";
import { cn } from "@/lib/utils";

export const papers = {
	navy: "bg-ink text-white [&_small]:text-[#cdd3f0]",
	0: "bg-[#e6eaf3]",
	60: "bg-[#fbe7cb]",
	70: "bg-[#e8e2fa]",
	80: "bg-mint",
};

export type DealNoteProps = {
	paper: Paper;
	address: string;
	title: string;
	detail: ReactNode;
	value: ReactNode;
	caption: string;
};

export function DealNote({
	paper,
	address,
	title,
	detail,
	value,
	caption,
}: DealNoteProps) {
	return (
		<div
			className={cn(
				"relative flex min-h-[158px] flex-col justify-between gap-3 overflow-hidden rounded-[6px] px-[22px] pt-[26px] pb-6 text-left leading-snug shadow-[0_8px_28px_rgb(10_14_50/.1)] wrap-anywhere [&_small]:text-sm",
				papers[paper],
			)}
		>
			<div aria-hidden="true" className="absolute inset-0">
				<div className="absolute inset-x-0 top-0.5 h-5">
					<Rim left={paper} right={paper} />
				</div>
				<div className="absolute inset-x-0 bottom-0.5 h-5">
					<Rim left={paper} right={paper} />
				</div>
				<div className="absolute top-1/2 -right-3 h-28 w-28 -translate-y-1/2 rounded-full bg-[repeating-radial-gradient(ellipse_at_center,currentColor_0_0.5px,transparent_1px_6px)] opacity-20 mask-radial-from-45%" />
				<div className="absolute top-1/2 right-2 size-16 -translate-y-1/2">
					<GuillocheRosette paper={paper} address={address} />
				</div>
			</div>
			<span className="grid pr-16">
				<strong className="font-semibold underline-offset-4 group-hover:underline">
					{title}
				</strong>
				<small>{detail}</small>
			</span>
			<span className="grid pr-16">
				<strong className="font-heading text-[32px] leading-[1.1] font-medium tracking-tight">
					{value}
				</strong>
				<small>{caption}</small>
			</span>
		</div>
	);
}
