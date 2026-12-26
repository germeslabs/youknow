import { cn } from "@/lib/utils";

export type PurchaseItem = {
	id: string;
	time: string;
	seller: string;
	price: string;
	/** What came back, as text. Null while the result is not final. */
	back: string | null;
	/** More came back than was paid. */
	isExtra: boolean;
};

/** The last purchases of one buyer, the newest first. */
export function PurchaseHistory({
	items,
	waiting,
}: {
	items: readonly PurchaseItem[];
	/** So many other purchases still wait for their result. */
	waiting: number;
}) {
	const isFinished = items.some(({ back }) => back !== null);
	return (
		<div className="grid gap-2 *:min-w-0">
			<b className="font-semibold">
				{isFinished
					? `Last finished purchases${waiting ? `, ${waiting} more ${waiting === 1 ? "is" : "are"} waiting` : ""}`
					: "Purchases"}
			</b>
			<ul>
				{items.map(({ id, time, seller, price, back, isExtra }) => (
					<li
						key={id}
						className="grid grid-cols-[auto_1fr_auto] gap-3.5 border-line border-t py-[9px]"
					>
						<span className="text-ink-soft">{time}</span>
						<span className="min-w-0 wrap-break-word">from {seller}</span>
						<span>
							{back === null ? (
								`${price} paid, not finished`
							) : (
								<>
									<b className={cn("font-semibold", isExtra && "text-good")}>
										{back} back
									</b>{" "}
									of {price}
								</>
							)}
						</span>
					</li>
				))}
			</ul>
		</div>
	);
}
