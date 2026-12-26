"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceCard, ChoiceGroup } from "@/components/ui/choice-group";
import { Countdown } from "@/components/ui/countdown";
import { DisplayText } from "@/components/ui/display-text";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { NumberStepper } from "@/components/ui/number-stepper";
import { SearchInput } from "@/components/ui/search-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Text } from "@/components/ui/text";
import { Example } from "./example";

const sellers = ["Meridian", "Slowhand", "Plumb", "Lantern"];

function FormControlExamples() {
	const [disabled, setDisabled] = useState(false);
	const [query, setQuery] = useState("");
	const [name, setName] = useState("");
	const [answer, setAnswer] = useState<"rise" | "fall">("rise");
	const [coin, setCoin] = useState("BTC");
	const [level, setLevel] = useState<"60" | "70" | "80">("80");
	const [sure, setSure] = useState(64);
	const [price, setPrice] = useState("2");
	const [copies, setCopies] = useState(3);
	const found = sellers.filter((seller) =>
		seller.toLowerCase().includes(query.trim().toLowerCase()),
	);

	return (
		<>
			<Example
				number="01"
				title="SearchInput, Select and Checkbox"
				controls={
					<Checkbox
						checked={disabled}
						onChange={(event) => setDisabled(event.target.checked)}
					>
						Disable all
					</Checkbox>
				}
			>
				<div className="grid items-start gap-5 md:grid-cols-3">
					<FormField
						label="Find a seller"
						hint={found.join(", ") || "No seller has this name."}
						disabled={disabled}
					>
						<SearchInput
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder="Name"
						/>
					</FormField>
					<FormField label="Show first" disabled={disabled}>
						<Select defaultValue="cheapest">
							<option value="cheapest">Cheapest</option>
							<option value="left">Most copies left</option>
							<option value="best" disabled>
								Best record, later
							</option>
						</Select>
					</FormField>
					<Checkbox hint="Over five rounds or more" disabled={disabled}>
						Only sellers right in 55% of calls
					</Checkbox>
				</div>
			</Example>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="02" title="SegmentedControl and Slider">
					<FormField label="Will the price go up?" disabled={disabled}>
						<SegmentedControl
							value={answer}
							onValueChange={setAnswer}
							options={[
								{ value: "rise", label: "Will rise" },
								{ value: "fall", label: "Won’t rise" },
							]}
						/>
					</FormField>
					<FormField
						label="How sure are you?"
						aside="50 to 80%"
						hint={
							sure <= 55
								? "Up to 55% counts as no firm opinion."
								: `${sure}% sure that it ${answer === "rise" ? "will" : "won’t"} rise.`
						}
						disabled={disabled}
					>
						<Slider
							min={50}
							max={80}
							value={sure}
							aria-valuetext={`${sure}%`}
							onChange={(event) => setSure(event.target.valueAsNumber)}
						/>
					</FormField>
					<SegmentedControl
						aria-label="How sure the seller is"
						disabled={disabled}
						value={level}
						onValueChange={setLevel}
						options={[
							{ value: "60", label: "60% sure", tone: "sand" },
							{ value: "70", label: "70% sure", tone: "lilac" },
							{ value: "80", label: "80% sure", tone: "mint" },
						]}
					/>
					<div className="grid gap-4 rounded-xl bg-paper-mint p-4">
						<DisplayText size="lg">
							<Countdown format="compact" seconds={65} />
						</DisplayText>
						<SegmentedControl
							variant="detailed"
							aria-label="Coin on the chart"
							disabled={disabled}
							value={coin}
							onValueChange={setCoin}
							options={[
								{ value: "BTC", label: "BTC", detail: "+0.074%" },
								{ value: "ETH", label: "ETH", detail: "−0.007%" },
								{ value: "SOL", label: "SOL", detail: "…" },
							]}
						/>
					</div>
				</Example>
				<Example number="03" title="ChoiceGroup and NumberStepper">
					<FormField label="Price of a copy, USDC" disabled={disabled}>
						<ChoiceGroup
							value={price}
							onValueChange={setPrice}
							className="grid-cols-4"
						>
							{["1", "2", "5"].map((amount) => (
								<ChoiceCard key={amount} value={amount}>
									{amount}
								</ChoiceCard>
							))}
							<ChoiceCard value="10" disabled>
								10
							</ChoiceCard>
						</ChoiceGroup>
					</FormField>
					<FormField
						label="Copies to sell"
						hint="Between 1 and 5 copies."
						disabled={disabled}
					>
						<NumberStepper
							value={copies}
							onValueChange={setCopies}
							max={5}
							decreaseLabel="Remove a copy"
							increaseLabel="Add a copy"
						/>
					</FormField>
				</Example>
			</div>
			<Example number="04" title="FormField, Input and NativeSelect">
				<div className="grid items-start gap-5 md:grid-cols-2">
					<FormField
						label="Name of the file"
						hint="Only you see it."
						error={name.trim() ? undefined : "Enter a name."}
						disabled={disabled}
					>
						<Input
							value={name}
							onChange={(event) => setName(event.target.value)}
						/>
					</FormField>
					<FormField label="File format" disabled={disabled}>
						<NativeSelect defaultValue="csv">
							<option value="csv">CSV</option>
							<option value="json">JSON</option>
						</NativeSelect>
					</FormField>
				</div>
				<Text tone="muted">
					A screen reader reads the label, hint and error together. Type a name
					to clear the error.
				</Text>
			</Example>
		</>
	);
}

export { FormControlExamples };
