"use client";
import { useId, useState } from "react";
import {
	Banknote,
	BanknoteFan,
	type BanknoteProps,
	ConfidenceNote,
	GuillocheRibbon,
	GuillocheRosette,
	ResultBanner,
	SellerAvatar,
} from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Example } from "./example";

const sellers = [
	"0x84B2c1F05d3E9a7640bC28Fe51d90A73E64819F3",
	"0xD70E48a92Bf6137cD05e84A1b39F62c0D8157C24",
	"0x31A46e0Dc87b52F91a3D64E8f07C2b95D1e0AB56",
] as const;
const short = (address: string) =>
	`${address.slice(0, 6)}…${address.slice(-4)}`;
const deposit = "from the seller’s deposit";
const results = {
	paid: [
		"Both right",
		"The seller was right",
		"You paid 2.94 USDC",
		"Both calls came true. The seller earned 2.94 and the rest came back.",
	],
	half: [
		"One right",
		"1 of 2 right",
		"You made 0.21 USDC",
		"One call was right and one was wrong. You got 2.21 back.",
	],
	win: [
		"Both wrong",
		"The seller was wrong",
		"You made 7.52 USDC",
		"Paid 5.00, got 12.52 back. The extra money came from the seller’s deposit.",
	],
	never: [
		"Never opened",
		"The forecast stayed sealed",
		"You made 8.00 USDC",
		"The seller never opened the forecast. You got everything back plus the full deposit.",
	],
	waiting: [
		"Waiting",
		"No end price yet",
		"Your 5.00 USDC is safe",
		"If no price arrives by 20:55, everyone gets their own money back.",
	],
	cancelled: [
		"Cancelled",
		"This round was cancelled",
		"You got all 5.00 USDC back",
		"There was no end price. Nobody won or lost.",
	],
} as const;
type Status = keyof typeof results;
function ticket(
	status: Exclude<Status, "waiting">,
	address: string,
): BanknoteProps {
	const back = { address, label: "Came back", caption: "of 5.00 paid" };
	switch (status) {
		case "never":
			return {
				address,
				state: "never",
				label: "Round 14",
				caption: "",
				stub: { amount: "+8.00", caption: deposit },
			};
		case "cancelled":
			return {
				...back,
				state: "cancelled",
				value: "5.00",
				stub: { amount: "0.00", caption: "won or lost" },
			};
		case "paid":
			return {
				...back,
				state: "opened",
				confidence: 70,
				outcome: "held",
				value: "2.06",
				stub: { amount: "2.94", caption: "the seller earned" },
			};
		case "half":
			return {
				...back,
				state: "opened",
				confidence: 60,
				caption: "of 2.00 paid",
				label: "Got back",
				outcome: "mixed",
				value: "2.21",
				stub: { amount: "+0.21", caption: deposit },
			};
		case "win":
			return {
				address,
				state: "opened",
				confidence: 80,
				outcome: "missed",
				label: "Your price",
				caption: "all of it came back",
				value: "5.00",
				stub: { amount: "+7.52", caption: deposit },
			};
	}
}
function Settlement({ address }: { address: string }) {
	const [status, setStatus] = useState<Status>("win");
	const [, label, title, description] = results[status];
	return (
		<Example number="03" title="Round result">
			<div className="flex flex-wrap gap-1">
				{(Object.keys(results) as Status[]).map((key) => (
					<Button
						key={key}
						size="sm"
						variant="ghost"
						aria-pressed={status === key}
						onClick={() => setStatus(key)}
					>
						{results[key][0]}
					</Button>
				))}
			</div>
			<div aria-live="polite">
				<ResultBanner {...{ status, label, title, description }}>
					{status === "waiting" ? (
						<ol className="grid gap-3 rounded-lg bg-white p-5">
							<li>Round ended at 14:55</li>
							<li>Waiting for the end price</li>
							<li>Payment pending</li>
						</ol>
					) : (
						<Banknote {...ticket(status, address)} />
					)}
				</ResultBanner>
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
