"use client";
import { useId, useState } from "react";
import {
	buyerPayout,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	sellerGain,
} from "#/features/forecast";
import {
	Banknote,
	BanknoteFan,
	ConfidenceNote,
	GuillocheRibbon,
	GuillocheRosette,
	LargeBanknote,
	SellerAvatar,
} from "#/widgets/banknotes";
import { noteFace } from "#/widgets/forecast";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Example } from "./example";
import { endings, sealedForecast } from "./forecast-example-data";

const sellers = [
	"0x84B2c1F05d3E9a7640bC28Fe51d90A73E64819F3",
	"0xD70E48a92Bf6137cD05e84A1b39F62c0D8157C24",
	"0x31A46e0Dc87b52F91a3D64E8f07C2b95D1e0AB56",
] as const;
const short = (address: string) =>
	`${address.slice(0, 6)}…${address.slice(-4)}`;
const deposit = "from the seller’s deposit";
const states = [
	"No answer yet",
	"Sealed",
	"Sand and lilac",
	"Mint, coupon torn off",
	"Never opened",
	"Cancelled",
] as const;
type State = (typeof states)[number];
function Settlement({ address }: { address: string }) {
	const [state, setState] = useState<State>("No answer yet");
	const { price, assets } = sealedForecast;
	const facts =
		state === "Never opened"
			? endings["Never opened"].facts
			: state === "Cancelled"
				? endings.Cancelled.facts
				: state === "Mint, coupon torn off"
					? endings["Both wrong"].facts
					: endings["Both right"].facts;
	const back = buyerPayout(facts, price);
	const change = -sellerGain(facts, price, 1);
	const unit = "USDC";
	const coupons =
		change > 0n
			? [
					{ label: "Price, back", value: formatExactUsdc(price), unit },
					{ label: "From the deposit", value: formatSignedUsdc(change), unit },
				]
			: [
					{ label: "Came back", value: formatUsdc(back), unit },
					...(change < 0n
						? [{ label: "To the seller", value: formatUsdc(change), unit }]
						: []),
				];
	return (
		<Example number="03" title="Large forecast note">
			<div className="flex flex-wrap gap-1">
				{states.map((option) => (
					<Button
						key={option}
						size="sm"
						variant="ghost"
						aria-pressed={option === state}
						onClick={() => setState(option)}
					>
						{option}
					</Button>
				))}
			</div>
			<div aria-live="polite" className="w-full max-w-[772px] min-w-0">
				{state === "No answer yet" ? (
					<LargeBanknote
						state="draft"
						address={address}
						faces={assets.map((asset) => ({ asset, answer: null }))}
					/>
				) : state === "Sealed" ? (
					<LargeBanknote
						state="sealed"
						assets={assets}
						address={address}
						coupons={[
							{ label: "Opens at", value: "14:00", unit: "for buyers" },
						]}
					/>
				) : facts.calls ? (
					<LargeBanknote
						state="opened"
						faces={facts.calls.map(noteFace)}
						address={address}
						coupons={coupons}
						torn={change > 0n}
					/>
				) : (
					<LargeBanknote
						state={state === "Cancelled" ? "cancelled" : "never"}
						assets={assets}
						address={address}
						coupons={coupons}
						torn={change > 0n}
					/>
				)}
			</div>
		</Example>
	);
}
export function BanknotesExamples() {
	const [address, setAddress] = useState<string>(sellers[0]);
	const [opened, setOpened] = useState(false);
	const [level, setLevel] = useState(71);
	const sliderId = useId();
	return (
		<>
			<Example number="01" title="Seller marks">
				<div className="flex flex-wrap gap-3">
					{sellers.map((id) => (
						<Button
							key={id}
							variant="outline"
							className="h-auto py-2 font-mono"
							aria-label={short(id)}
							aria-pressed={address === id}
							onClick={() => setAddress(id)}
						>
							<SellerAvatar address={id} />
							{short(id)}
							{address === id ? " ✓" : ""}
						</Button>
					))}
				</div>
				<div className="flex items-center gap-4">
					<div className="relative size-28">
						<GuillocheRosette address={address} />
					</div>
					<div className="relative h-12 flex-1">
						<GuillocheRibbon paper={80} />
					</div>
				</div>
			</Example>
			<Example
				number="02"
				title="Forecast"
				controls={
					<Button onClick={() => setOpened(!opened)}>
						{opened ? "Seal again" : "Open forecast"}
					</Button>
				}
			>
				{/* Not the notes: the slider already says the level they repeat. */}
				<p role="status" className="sr-only">
					{opened && "The forecast is open"}
				</p>
				<div className="grid max-w-[820px] gap-3">
					{opened ? (
						<>
							<ConfidenceNote
								address={address}
								call="ETH will rise"
								confidence={level}
								result="Right"
							/>
							<ConfidenceNote
								address={address}
								call="SOL won’t rise"
								confidence={62}
								result="Wrong"
							/>
						</>
					) : (
						<Banknote
							state="sealed"
							address={address}
							label="Round 14"
							caption="Opens at 12:00"
							stub={{
								label: "If wrong, up to",
								amount: "+7.52",
								caption: deposit,
							}}
						/>
					)}
				</div>
				{opened && (
					<label htmlFor={sliderId} className="grid gap-2">
						ETH confidence
						<Slider
							id={sliderId}
							aria-valuetext={`${level}%`}
							min={50}
							max={80}
							value={level}
							onChange={(e) => setLevel(e.target.valueAsNumber)}
						/>
					</label>
				)}
			</Example>
			<Settlement address={address} />
			<Example number="04" title="What comes back">
				<p>
					If both calls are wrong, a more confident seller pays more from the
					deposit. You paid 5.00 USDC.
				</p>
				<div className="max-w-[510px]">
					<BanknoteFan
						notes={[
							{ confidence: 60, amount: "7.48" },
							{ confidence: 70, amount: "9.82" },
							{ confidence: 80, amount: "12.52" },
						]}
					/>
				</div>
			</Example>
		</>
	);
}
