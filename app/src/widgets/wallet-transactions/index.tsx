import type { ReactNode } from "react";
import { CurrencyAmount, IntegrationLogo } from "#/features/product-display";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Spinner } from "@/components/ui/spinner";
import { Timeline, TimelineItem } from "@/components/ui/timeline";
import { cn } from "@/lib/utils";

const panel =
	"rounded-lg border border-line bg-ground px-4 py-3.5 wrap-anywhere";

export function WalletOption({
	name,
	icon,
	hint,
	onSelect,
}: {
	name: string;
	icon: ReactNode;
	hint?: string;
	onSelect: () => void;
}) {
	return (
		<Button
			variant="secondary"
			className="grid min-h-[58px] grid-cols-[28px_1fr_auto] gap-3.5 rounded-lg px-4 text-left font-semibold hover:border-ink"
			onClick={onSelect}
		>
			{icon}
			{name}
			<span className="text-sm font-normal text-ink-soft">{hint}</span>
		</Button>
	);
}

export function WalletSelector({
	children,
	onHelp,
}: {
	children: ReactNode;
	onHelp: () => void;
}) {
	return (
		<>
			<fieldset aria-label="Wallets" className="grid gap-2">
				{children}
			</fieldset>
			<Button
				className="min-h-0 justify-self-start font-normal"
				variant="link"
				onClick={onHelp}
			>
				I don’t have a wallet
			</Button>
		</>
	);
}

export function PaymentSourceSelector({
	wallet,
	address,
	balance,
	onChange,
}: {
	wallet: string;
	address: ReactNode;
	balance: ReactNode;
	onChange: () => void;
}) {
	return (
		<div
			className={cn(panel, "flex flex-wrap items-center justify-between gap-2")}
		>
			<div>
				<strong>{wallet}</strong>
				<p className="text-sm text-ink-soft">
					{address} · {balance}
				</p>
			</div>
			<Button variant="link" size="sm" onClick={onChange}>
				Change wallet
			</Button>
		</div>
	);
}

export function TransactionSummary({
	price,
	returns,
	after,
}: {
	price: ReactNode;
	returns: ReactNode;
	after: string;
}) {
	return (
		<dl
			className={cn(
				panel,
				"grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] [&>div]:grid [&>div]:content-start gap-x-7 gap-y-2.5 text-sm text-ink-soft [&_dd]:font-[family-name:var(--besley)] [&_dd]:text-[25px] [&_dd]:font-medium [&_dd]:text-ink",
			)}
		>
			<div>
				<dt>You pay now</dt>
				<dd>{price}</dd>
			</div>
			<div>
				<dt>You get back after {after}</dt>
				<dd>{returns}</dd>
			</div>
		</dl>
	);
}

export function SignatureRequest({
	wallet,
	icon,
	children,
}: {
	wallet: string;
	icon?: ReactNode;
	children: ReactNode;
}) {
	return (
		<>
			{children}
			<div className={cn(panel, "flex items-center gap-3.5")}>
				{icon}
				<div>
					<strong>Confirm in {wallet}</strong>
					<p className="text-sm text-ink-soft">
						No window? Open {wallet} yourself.
					</p>
				</div>
				<Spinner className="ml-auto" />
			</div>
		</>
	);
}

/** What the person reads while the payment is on its way. None of them says how it ends. */
const progressNotes = {
	usual:
		"Usually up to 20 seconds. You can close this window, it goes on by itself.",
	late: "It takes longer than usual. You can close this window, it goes on by itself.",
	unchecked:
		"We can’t check it now. The payment may still go through, so don’t pay again.",
};

export function TransactionProgress({
	phase,
	completion,
	delay,
}: {
	phase: "queued" | "sent";
	completion: ReactNode;
	/** `late`: longer than usual. `unchecked`: the last known phase, its state can't be read now. */
	delay?: "late" | "unchecked";
}) {
	return (
		<>
			<Timeline>
				<TimelineItem state="completed" title="You signed" />
				<TimelineItem
					state="current"
					title={
						<span className="inline-flex items-center gap-2">
							<IntegrationLogo name="base" label="" className="size-[18px]" />
							{phase === "queued"
								? "Queued for Base Sepolia"
								: "Sending it to Base Sepolia"}
						</span>
					}
				/>
				<TimelineItem title={completion} />
			</Timeline>
			<p role="status" className="text-sm text-ink-soft">
				{progressNotes[delay ?? "usual"]}
			</p>
		</>
	);
}

export function TransactionStatus({
	state,
	title,
	children,
}: {
	state: "pending" | "success" | "error";
	title: ReactNode;
	children?: ReactNode;
}) {
	return (
		<Alert
			live
			tone={state === "success" ? "good" : state === "error" ? "bad" : "info"}
			title={title}
		>
			{children}
		</Alert>
	);
}

/** After a payment that was not taken: the money is where it was. */
export function UntouchedBalance({ amount }: { amount: string }) {
	return (
		<div className={cn(panel, "flex items-center gap-3.5")}>
			<IntegrationLogo name="usdc" label="" className="size-7" />
			<div>
				<strong>
					<CurrencyAmount value={amount} currency="test USDC" />
				</strong>
				<p className="text-sm text-ink-soft">still in your wallet</p>
			</div>
		</div>
	);
}

export function InsufficientBalance({
	address,
	balance,
	faucet,
}: {
	address: string;
	balance: ReactNode;
	faucet: ReactNode;
}) {
	return (
		<>
			<p>
				You have {balance}. Get free test USDC from Circle, the company behind
				it.
			</p>
			<Timeline>
				<TimelineItem title="Copy your wallet address" state="current">
					<p className="wrap-anywhere">{address}</p>
					<CopyButton text={address}>Copy address</CopyButton>
				</TimelineItem>
				<TimelineItem title="Paste it at Circle’s faucet on Base Sepolia">
					{faucet}
				</TimelineItem>
				<TimelineItem title="Come back here and go on" />
			</Timeline>
		</>
	);
}
