/** The newest purchase of the market. Give every purchase its own `key`: a new one slides in. */
export function LatestDeal({
	buyer,
	seller,
	price,
	when,
}: {
	buyer: string;
	seller: string;
	/** In USDC, as text. */
	price: string;
	/** How long ago, as text. */
	when: string;
}) {
	return (
		<p className="mt-6 flex min-h-[46px] items-center gap-2.5 border-ink/25 border-t pt-4 *:animate-in *:fade-in *:slide-in-from-bottom-2 *:duration-700 motion-reduce:*:animate-none">
			<i className="size-[9px] flex-none rounded-full bg-good" />
			<span className="min-w-0 wrap-break-word">
				<b className="font-semibold">{buyer}</b> bought a forecast from{" "}
				<b className="font-semibold">{seller}</b> for {price} USDC, {when}
			</span>
		</p>
	);
}
