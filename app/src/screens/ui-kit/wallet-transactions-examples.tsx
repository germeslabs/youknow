"use client";

import { useEffect, useRef, useState } from "react";
import {
	InsufficientBalance,
	PaymentSourceSelector,
	SignatureRequest,
	TransactionProgress,
	TransactionStatus,
	TransactionSummary,
	UntouchedBalance,
	WalletOption,
	WalletSelector,
} from "#/widgets/wallet-transactions";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTrigger,
} from "@/components/ui/dialog";
import { KeyValueList } from "@/components/ui/key-value-list";
import { NativeSelect } from "@/components/ui/native-select";
import { StepIndicator } from "@/components/ui/step-indicator";
import { Timeline, TimelineItem } from "@/components/ui/timeline";
import { icons } from "./wallet-transactions-icons";

const wallets = {
	metamask: { name: "MetaMask", hint: "Installed" },
	coinbase: { name: "Coinbase Wallet", hint: "" },
	wc: { name: "WalletConnect", hint: "Other wallets" },
};
type Wallet = keyof typeof wallets;
function mark(id: Wallet) {
	return (
		<span
			aria-hidden="true"
			className="size-7 shrink-0 bg-contain bg-center bg-no-repeat"
			style={{ backgroundImage: `url("${icons[id]}")` }}
		/>
	);
}
const titles = {
	choose: "Log in with your wallet",
	help: "Get a wallet first",
	network: "Switch to Base Sepolia",
	low: "You need 5 USDC",
	review: "Buy Meridian’s forecast?",
	sign: "Pay 5.00 USDC",
	paused: "Payments are paused",
	sold: "Someone took the last copy",
	failed: "The payment did not go through",
	queued: "Buying your copy",
	sent: "Buying your copy",
	done: "The copy is yours",
	other: "Slowhand’s forecast",
	faucet: "Circle faucet preview",
};
type Step = keyof typeof titles;
const key = "ui-kit:meridian:14:payment";
const scenarios = [
	"Success",
	"Pending",
	"Slow payment",
	"Status unavailable",
	"Wrong network",
	"Insufficient balance",
	"Payments paused",
	"Sold out",
	"Payment failed",
];
const address = "0x000000000000000000000000000000000000dE00";

/** Moves the focus into a new step, and the window back to its heading: a tall step would scroll it away. */
function focusPanel(node: HTMLFieldSetElement | null) {
	if (!node) return;
	node.focus({ preventScroll: true });
	const dialog = node.closest('[role="dialog"]');
	if (dialog) dialog.scrollTop = 0;
}

// The browser can refuse the storage, even to read it. The payment then lives only in the state of the page.
function readSaved() {
	try {
		return sessionStorage.getItem(key);
	} catch {
		return null;
	}
}
function save(value: string | null) {
	try {
		if (value === null) sessionStorage.removeItem(key);
		else sessionStorage.setItem(key, value);
	} catch {}
}

export function PaymentDemo() {
	const [open, setOpen] = useState(false);
	const [scenario, setScenario] = useState("Success");
	const [wallet, setWallet] = useState<Wallet>("metamask");
	const [step, setStep] = useState<Step>("choose");
	const [cancelled, setCancelled] = useState(false);
	const [ready, setReady] = useState(false);
	const locked = useRef(false);
	const waiting = step === "sign";
	const pending = step === "queued" || step === "sent";
	const delay =
		scenario === "Slow payment"
			? "late"
			: scenario === "Status unavailable"
				? "unchecked"
				: undefined;
	const settled = step === "done";
	const name = wallets[wallet].name;
	useEffect(() => {
		const [phase, id, saved] = readSaved()?.split(":") ?? [];
		if (
			(phase === "queued" || phase === "sent" || phase === "done") &&
			(id === "metamask" || id === "coinbase" || id === "wc")
		) {
			setStep(phase);
			setWallet(id);
			if (phase !== "done")
				setScenario(saved && scenarios.includes(saved) ? saved : "Pending");
			locked.current = true;
		}
		setReady(true);
	}, []);

	function record(phase: "queued" | "sent" | "done", mode = scenario) {
		save(`${phase}:${wallet}:${mode}`);
		setScenario(mode);
		setStep(phase);
	}
	function confirm() {
		if (locked.current) return;
		locked.current = true;
		switch (scenario) {
			case "Payments paused":
				setStep("paused");
				break;
			case "Sold out":
				setStep("sold");
				break;
			case "Payment failed":
				setStep("failed");
				break;
			case "Pending":
			case "Slow payment":
			case "Status unavailable":
				record("queued");
				break;
			default:
				record("done");
		}
	}
	function reject() {
		if (locked.current) return;
		setCancelled(true);
		setStep("choose");
		setOpen(false);
	}
	function changeOpen(next: boolean) {
		setCancelled(false);
		// Closing the window does not close the request in the wallet: it can still be confirmed there.
		if (!waiting && !pending && !settled) {
			setStep("choose");
			locked.current = false;
		}
		setOpen(next);
	}
	function select(id: Wallet) {
		setWallet(id);
		setStep(
			scenario === "Wrong network"
				? "network"
				: scenario === "Insufficient balance"
					? "low"
					: "review",
		);
	}
	const progress =
		step === "review" ? 1 : step === "sign" ? 2 : pending ? 3 : 0;
	return (
		<>
			<label htmlFor="demo-scenario" className="grid min-w-0 gap-2">
				Demo scenario
				<NativeSelect
					id="demo-scenario"
					disabled={!ready || waiting || pending || settled}
					value={scenario}
					onChange={(e) => setScenario(e.target.value)}
				>
					{scenarios.map((s) => (
						<option key={s}>{s}</option>
					))}
				</NativeSelect>
			</label>
			<KeyValueList
				items={[
					{ label: "Forecast", value: "Meridian, 14:00" },
					{ label: "Price", value: "5.00 test USDC" },
				]}
			/>
			{cancelled && (
				<TransactionStatus
					state="error"
					title="Payment cancelled. Nothing was charged."
				/>
			)}
			{waiting && (
				<TransactionStatus state="pending" title="Waiting for your wallet">
					Confirm or reject the payment in {name}.
				</TransactionStatus>
			)}
			{(pending || settled) && (
				<TransactionStatus
					state={pending ? "pending" : "success"}
					title={
						settled
							? "The copy is yours"
							: delay === "late"
								? "Payment pending, longer than usual"
								: delay === "unchecked"
									? "We can’t check it now"
									: "Payment pending"
					}
				>
					{name} · {step}
				</TransactionStatus>
			)}
			<Dialog open={open} onOpenChange={changeOpen}>
				<DialogTrigger asChild>
					<Button disabled={!ready}>
						{waiting
							? "Back to payment"
							: pending
								? "View payment"
								: settled
									? "View receipt"
									: "Buy forecast"}
					</Button>
				</DialogTrigger>
				<DialogContent
					title={titles[step]}
					description={
						step === "choose"
							? "Then you come straight back to this forecast."
							: undefined
					}
				>
					{progress > 0 && (
						<StepIndicator
							className="order-first"
							current={progress}
							total={3}
							hideLabel
						/>
					)}
					<fieldset
						key={step}
						ref={focusPanel}
						aria-label={titles[step]}
						tabIndex={-1}
						className="grid gap-4 outline-none"
					>
						{step === "choose" && (
							<WalletSelector onHelp={() => setStep("help")}>
								{(Object.keys(wallets) as Wallet[]).map((id) => (
									<WalletOption
										key={id}
										{...wallets[id]}
										icon={mark(id)}
										onSelect={() => select(id)}
									/>
								))}
							</WalletSelector>
						)}
						{step === "help" && (
							<>
								<p className="text-ink-soft">
									It holds your USDC, pays for forecasts and receives what comes
									back.
								</p>
								<Timeline>
									<TimelineItem title="Install MetaMask. It is free." />
									<TimelineItem title="Create a wallet. Write down its secret phrase and never share it, not even with us." />
									<TimelineItem title="Come back here. We keep your place." />
								</Timeline>
								<Button asChild>
									<a
										href="https://metamask.io/download/"
										target="_blank"
										rel="noreferrer"
									>
										{mark("metamask")} Get MetaMask
									</a>
								</Button>
								<Button variant="secondary" onClick={() => setStep("choose")}>
									Back
								</Button>
							</>
						)}
						{step === "network" && (
							<Button onClick={() => setStep("review")}>Switch network</Button>
						)}
						{step === "low" && (
							<InsufficientBalance
								address={address}
								balance="0.00 test USDC"
								faucet={
									<Button size="sm" onClick={() => setStep("faucet")}>
										Open Circle faucet demo
									</Button>
								}
							/>
						)}
						{step === "faucet" && (
							<>
								<p>Base Sepolia · Test USDC only</p>
								<p className="wrap-anywhere">{address}</p>
								<Button onClick={() => setStep("review")}>
									Simulate top-up and return
								</Button>
							</>
						)}
						{step === "review" && (
							<>
								<TransactionSummary
									price="5.00"
									returns="0.72 to 13.00"
									after="14:55"
								/>
								<p className="text-ink-soft">
									The more wrong the seller is, the more comes back. It goes to
									your wallet by itself.
								</p>
								<PaymentSourceSelector
									wallet={name}
									address="0x0000…dE00"
									balance="20.00 test USDC"
									onChange={() => setStep("choose")}
								/>
								<p className="text-sm">
									<strong>You can’t cancel it.</strong> Sales close at 13:59:30.
									Wallets with expiring signatures are not supported.
								</p>
								<Button onClick={() => setStep("sign")}>Pay 5.00 USDC</Button>
							</>
						)}
						{step === "sign" && (
							<>
								<p className="text-ink-soft">
									The contract holds it until the round ends.
								</p>
								<SignatureRequest wallet={name} icon={mark(wallet)}>
									<KeyValueList
										items={[
											{ label: "Forecast", value: "Meridian, 14:00" },
											{ label: "Network fee", value: "0.00" },
										]}
									/>
								</SignatureRequest>
								<div className="grid grid-cols-2 gap-2 border-t border-dashed border-[#8a6fc9] pt-3.5 text-sm text-[#5a3fa0]">
									<span className="col-span-2">
										Demo: answer for the wallet
									</span>
									<Button
										variant="secondary"
										className="border-[#8a6fc9] px-2 text-inherit"
										aria-label="Confirm payment"
										onClick={confirm}
									>
										Confirm
									</Button>
									<Button
										variant="secondary"
										className="border-[#8a6fc9] px-2 text-inherit"
										onClick={reject}
									>
										Reject
									</Button>
								</div>
							</>
						)}
						{pending && (
							<>
								<TransactionProgress
									phase={step}
									completion="The copy is yours"
									delay={delay}
								/>
								<Button
									onClick={() =>
										delay === "unchecked"
											? record(step, "Pending")
											: record(step === "queued" ? "sent" : "done")
									}
								>
									{delay === "unchecked"
										? "Simulate a working check"
										: step === "queued"
											? "Simulate sending"
											: "Simulate success"}
								</Button>
							</>
						)}
						{settled && (
							<KeyValueList
								items={[
									{ label: "Forecast", value: "Meridian, 14:00" },
									{ label: name, value: "5.00 test USDC paid" },
								]}
							/>
						)}
						{(step === "failed" || step === "paused") && (
							<>
								<p className="text-ink-soft">
									{step === "paused"
										? "We can’t send payments right now, so we did not take yours. Nothing was charged. It is usually back in a few minutes."
										: "Nothing was charged."}
								</p>
								<UntouchedBalance amount="20.00" />
								{step === "failed" && (
									<p className="text-sm text-ink-soft">
										Sales close at 13:59:30, so there is time.
									</p>
								)}
								<Button
									onClick={() => {
										locked.current = false;
										setScenario("Success");
										setStep("review");
									}}
								>
									Try again
								</Button>
							</>
						)}
						{step === "sold" && (
							<>
								<p>
									Nothing was charged. For the same hour you can buy from
									Slowhand.
								</p>
								<KeyValueList
									items={[{ label: "Slowhand", value: "2.00 USDC, 3 left" }]}
								/>
								<Button onClick={() => setStep("other")}>
									See Slowhand’s forecast
								</Button>
							</>
						)}
						{step === "other" && (
							<TransactionSummary
								price="2.00"
								returns="0.29 to 5.20"
								after="14:55"
							/>
						)}
						{step !== "sign" && step !== "help" && (
							<DialogClose asChild>
								<Button variant="secondary">
									{step === "review" || step === "choose"
										? "Not now"
										: step === "sold"
											? "Back to the market"
											: "Close window"}
								</Button>
							</DialogClose>
						)}
					</fieldset>
				</DialogContent>
			</Dialog>
			{settled && (
				<Button
					variant="secondary"
					onClick={() => {
						save(null);
						locked.current = false;
						setStep("choose");
					}}
				>
					Reset demo
				</Button>
			)}
		</>
	);
}

export function DepositPreview() {
	const [sent, setSent] = useState(false);
	return (
		<>
			<p className="text-ink-soft">Signature and progress layouts only.</p>
			<Dialog onOpenChange={() => setSent(false)}>
				<DialogTrigger asChild>
					<Button variant="secondary">Preview deposit</Button>
				</DialogTrigger>
				<DialogContent
					title={sent ? "Sealing your forecast" : "Put in 4.80 USDC"}
				>
					<fieldset
						key={sent ? "sent" : "sign"}
						className="grid min-w-0 gap-4 outline-none"
						ref={focusPanel}
						tabIndex={-1}
						aria-label={sent ? "Deposit on its way" : "Deposit signature"}
					>
						{sent ? (
							<TransactionProgress phase="sent" completion="It is on sale" />
						) : (
							<>
								<p className="text-ink-soft">
									The contract holds your deposit until the round ends.
								</p>
								<SignatureRequest wallet="MetaMask" icon={mark("metamask")}>
									<KeyValueList
										items={[
											{ label: "You sell", value: "3 copies, 1.00 USDC each" },
											{ label: "Network fee", value: "0.00" },
										]}
									/>
								</SignatureRequest>
								<Button onClick={() => setSent(true)}>
									Simulate a signature
								</Button>
							</>
						)}
						<DialogClose asChild>
							<Button variant="secondary">Close preview</Button>
						</DialogClose>
					</fieldset>
				</DialogContent>
			</Dialog>
		</>
	);
}
