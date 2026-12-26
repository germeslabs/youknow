"use client";

import { useState } from "react";
import {
	formatExactUsdc,
	formatUsdc,
	returnLimits,
	usdc,
} from "#/features/forecast";
import { IntegrationLogo } from "#/features/product-display";
import {
	InsufficientBalance,
	PaymentSourceSelector,
	SignatureRequest,
	TransactionProgress,
	TransactionSummary,
	WalletOption,
	WalletSelector,
} from "#/widgets/wallet-transactions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { KeyValueList } from "@/components/ui/key-value-list";
import { StepIndicator } from "@/components/ui/step-indicator";
import { times, wallet } from "./forecast-example-data";

export type PaymentStep = "wallet" | "funds" | "check" | "sign" | "sending";

const progress = { wallet: 0, funds: 0, check: 1, sign: 2, sending: 3 };

/** The payment window with a simulated wallet. Nothing is signed or sent. */
export function PaymentWindow({
	step,
	kind,
	amount,
	balance,
	onStep,
	onConnect,
	onFunds,
	onReject,
	onDone,
}: {
	/** Null when the window is closed. */
	step: PaymentStep | null;
	kind: "purchase" | "deposit";
	amount: bigint;
	balance: bigint | null;
	onStep: (step: PaymentStep | null) => void;
	onConnect: () => void;
	onFunds: () => void;
	onReject: () => void;
	onDone: () => void;
}) {
	// Keeps the last step on the screen while the window closes.
	const [shown, setShown] = useState<PaymentStep>("check");
	if (step && step !== shown) setShown(step);
	const text = `${formatExactUsdc(amount)} USDC`;
	const isPurchase = kind === "purchase";
	const pay = isPurchase ? `Pay ${text}` : `Put in ${text}`;
	const titles = {
		wallet: "Connect a wallet",
		funds: `You need ${text}`,
		check: "Buy this forecast?",
		sign: pay,
		sending: isPurchase ? "Buying your copy" : "Sealing your forecast",
	};
	const { least, neverOpened } = returnLimits(amount);
	return (
		<Dialog
			open={step !== null}
			onOpenChange={(open) => {
				if (open) return;
				if (step === "sign") onReject();
				onStep(null);
			}}
		>
			<DialogContent title={titles[shown]}>
				{progress[shown] > 0 ? (
					<StepIndicator
						className="order-first"
						current={progress[shown]}
						total={3}
						hideLabel
					/>
				) : null}
				<div className="grid min-w-0 gap-4">
					{shown === "wallet" ? (
						<WalletSelector onHelp={() => onStep("funds")}>
							<WalletOption
								name="MetaMask"
								hint="Installed"
								icon={<IntegrationLogo name="metamask" label="" />}
								onSelect={onConnect}
							/>
							<WalletOption
								name="Coinbase Wallet"
								icon={<IntegrationLogo name="coinbase" label="" />}
								onSelect={onConnect}
							/>
						</WalletSelector>
					) : null}
					{shown === "funds" ? (
						<InsufficientBalance
							address={wallet}
							balance={`${formatExactUsdc(balance ?? usdc(0))} USDC`}
							faucet={
								<Button size="sm" onClick={onFunds}>
									Demo: get 20 test USDC
								</Button>
							}
						/>
					) : null}
					{shown === "check" ? (
						<>
							<TransactionSummary
								price={formatExactUsdc(amount)}
								returns={`${formatUsdc(least)} to ${formatUsdc(neverOpened)}`}
								after={times.ends}
							/>
							<PaymentSourceSelector
								wallet="MetaMask"
								address="0x4f1b…a2c8"
								balance={`${formatExactUsdc(balance ?? usdc(0))} test USDC`}
								onChange={() => onStep("wallet")}
							/>
							<p className="text-sm">
								<strong>You can’t cancel it.</strong> The more wrong the seller
								is, the more comes back.
							</p>
							<Button onClick={() => onStep("sign")}>{pay}</Button>
						</>
					) : null}
					{shown === "sign" ? (
						<>
							<SignatureRequest
								wallet="MetaMask"
								icon={<IntegrationLogo name="metamask" label="" />}
							>
								<p className="text-ink-soft">
									The contract holds {isPurchase ? "it" : "your deposit"} until
									the round ends.
								</p>
								<KeyValueList
									items={[
										{ label: isPurchase ? "Price" : "Deposit", value: text },
										{ label: "Network fee", value: "0.00" },
									]}
								/>
							</SignatureRequest>
							<Button onClick={() => onStep("sending")}>
								Demo: confirm in the wallet
							</Button>
							<Button
								variant="secondary"
								onClick={() => {
									onReject();
									onStep(null);
								}}
							>
								Demo: reject
							</Button>
						</>
					) : null}
					{shown === "sending" ? (
						<>
							<TransactionProgress
								phase="sent"
								completion={
									isPurchase ? "The copy is yours" : "Your forecast is on sale"
								}
							/>
							<Button onClick={onDone}>Demo: the network confirms</Button>
						</>
					) : null}
				</div>
			</DialogContent>
		</Dialog>
	);
}
