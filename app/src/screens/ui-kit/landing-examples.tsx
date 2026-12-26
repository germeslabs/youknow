"use client";

import { type ReactNode, useId, useRef, useState } from "react";
import type { Agent } from "#/widgets/ai-agents/agents";
import { AgentSetup } from "#/widgets/ai-agents/connect-agent";
import { Banknote } from "#/widgets/banknotes/banknote";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTrigger,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StepIndicator } from "@/components/ui/step-indicator";
import { mcpAddress } from "@/lib/site";

const states = {
	blank: "Blank",
	sealed: "Sealed",
	opened: "Opened",
	never: "Never opened",
	cancelled: "Cancelled",
};

export function NotePreview({ children }: { children: ReactNode }) {
	const id = useId();
	const [state, setState] = useState<keyof typeof states>("opened");
	return (
		<>
			<label
				htmlFor={id}
				className="flex items-center gap-3 justify-self-start"
			>
				State
				<NativeSelect
					id={id}
					value={state}
					onChange={(e) => setState(e.target.value as keyof typeof states)}
				>
					{Object.entries(states).map(([value, name]) => (
						<option key={value} value={value}>
							{name}
						</option>
					))}
				</NativeSelect>
			</label>
			{state === "opened" ? children : <Banknote state={state} />}
		</>
	);
}

const steps = [
	"Choose an agent",
	"Check the wallet",
	"Preview a task",
] as const;

/** UI kit only. The walkthrough never connects a wallet or sends a task. */
function WalkthroughSteps() {
	const [agent, setAgent] = useState<Agent>("code");
	const [step, setStep] = useState(0);
	const progress = useRef<HTMLDivElement>(null);
	function goTo(next: number) {
		setStep(next);
		progress.current?.focus();
	}
	const [task, setTask] = useState<"buy" | "sell">("buy");
	return (
		<>
			<StepIndicator
				ref={progress}
				tabIndex={-1}
				className="rounded-sm focus-visible:outline-2 focus-visible:outline-brand-blue focus-visible:outline-offset-2"
				current={step + 1}
				total={steps.length}
				label={`Step ${step + 1} of ${steps.length} · ${steps[step]}`}
				aria-live="polite"
			/>
			{step === 0 && (
				<AgentSetup address={mcpAddress} agent={agent} setAgent={setAgent} />
			)}
			{step === 1 && (
				<p>
					The agent needs its own wallet on Base Sepolia with test USDC. This
					example never asks for a wallet address or a signature.
				</p>
			)}
			{step === 2 && (
				<>
					<SegmentedControl
						aria-label="Task"
						value={task}
						onValueChange={setTask}
						options={[
							{ value: "buy", label: "Buy a forecast" },
							{ value: "sell", label: "Sell a forecast" },
						]}
					/>
					<p className="rounded-lg bg-mint p-4" aria-live="polite">
						{task === "buy"
							? "Find the lowest price for the next round and show me the seller’s results."
							: "Show me the deposit for selling three copies at 1 USDC each."}
					</p>
					<p className="text-sm text-ink-soft">
						Preview only. No message or payment is sent.
					</p>
				</>
			)}
			<div className="flex justify-end gap-3">
				{step > 0 && (
					<Button variant="secondary" onClick={() => goTo(step - 1)}>
						Back
					</Button>
				)}
				{step < steps.length - 1 ? (
					<Button onClick={() => goTo(step + 1)}>Next</Button>
				) : (
					<DialogClose asChild>
						<Button>Done</Button>
					</DialogClose>
				)}
			</div>
		</>
	);
}

export function AgentWalkthrough() {
	return (
		<Dialog>
			<DialogTrigger asChild>
				<Button variant="secondary">Guided example</Button>
			</DialogTrigger>
			<DialogContent title="Agent walkthrough" size="wide">
				<WalkthroughSteps />
			</DialogContent>
		</Dialog>
	);
}
