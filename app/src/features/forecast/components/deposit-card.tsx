import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DisplayText } from "@/components/ui/display-text";
import { formatExactUsdc } from "../domain/money";

/**
 * The deposit next to the button that goes on with it. Without enough money the button is off, and the text says
 * what to do.
 */
export function DepositCard({
	deposit,
	balance,
	action,
	onContinue,
	onGetUsdc,
	onChangeOffer,
	children,
}: {
	deposit: bigint;
	/** Null without a wallet: then the wallet is asked for later. */
	balance: bigint | null;
	action: string;
	onContinue: () => void;
	onGetUsdc: () => void;
	/** Leads to the price and the copies, when they are on another step. */
	onChangeOffer?: () => void;
	/** What the person agrees to with the button. */
	children?: ReactNode;
}) {
	const isPoor = balance !== null && balance < deposit;
	return (
		<div className="grid min-w-0 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(220px,auto)] sm:gap-4">
			<div className="grid min-w-0 gap-1">
				<p className="flex flex-wrap items-baseline justify-between gap-x-4 sm:grid">
					<span className="text-sm text-ink-soft">You put in now</span>
					<DisplayText>{formatExactUsdc(deposit)} USDC</DisplayText>
				</p>
				{isPoor ? null : children}
				<div role="status" className="text-sm text-bad empty:hidden">
					{isPoor ? (
						<>
							You have {formatExactUsdc(balance)} USDC.{" "}
							{onChangeOffer ? (
								<InlineButton onClick={onChangeOffer}>
									Change the price or copies
								</InlineButton>
							) : (
								"Sell fewer copies, lower the price"
							)}{" "}
							or <InlineButton onClick={onGetUsdc}>get test USDC</InlineButton>.
						</>
					) : null}
				</div>
			</div>
			<Button disabled={isPoor} onClick={onContinue}>
				{action}
			</Button>
		</div>
	);
}

function InlineButton(props: { onClick: () => void; children: ReactNode }) {
	return (
		<Button
			variant="link"
			className="inline min-h-0 text-sm font-semibold text-inherit"
			{...props}
		/>
	);
}
