import type { ReactNode } from "react";
import { Heading } from "@/components/ui/heading";
import type { SellerRecord } from "../domain/records";
import { SellerStats } from "./seller-stats";

/** Who the seller is. Without a record it ends after the address, and nothing looks missing. */
export function SellerProfile({
	avatar,
	title,
	address,
	level = 1,
	record,
}: {
	/** 72 pixels. */
	avatar: ReactNode;
	/** The short address, or a name from our own list. */
	title: ReactNode;
	/** All of the address, so that two alike can be told apart. */
	address: ReactNode;
	level?: 1 | 2;
	record?: SellerRecord;
}) {
	return (
		<section className="grid min-w-0 gap-5">
			<div className="flex min-w-0 items-center gap-4">
				{avatar}
				<div className="grid min-w-0 gap-1">
					<Heading level={level} size="lg" className="text-[26px]">
						{title}
					</Heading>
					<div className="text-sm text-ink-soft">{address}</div>
				</div>
			</div>
			{record ? <SellerStats record={record} /> : null}
		</section>
	);
}
