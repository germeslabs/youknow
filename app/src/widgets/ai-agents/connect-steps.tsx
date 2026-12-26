"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { Heading } from "@/components/ui/heading";
import { Link } from "@/components/ui/link";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StepIndicator } from "@/components/ui/step-indicator";
import { Timeline, TimelineItem } from "@/components/ui/timeline";
import {
	type AgentForecast,
	AgentMessage,
	type AgentTask,
	type PaymentTarget,
} from "./agent-message";
import { AgentSelector } from "./agent-selector";
import { type Agent, agents } from "./agents";

/** What an agent needs from us. The same in every place where a person can connect one. */
type AgentConnection = {
	/** The address of our MCP server. */
	address: string;
	deployment: PaymentTarget;
	/** Where a person gets free test USDC. */
	faucetHref: string;
	/** The next round on sale. */
	round: { starts: string; ends: string };
};
type Step = 1 | 2 | 3;

const tasks = [
	{ value: "buy", label: "Buy a forecast" },
	{ value: "sell", label: "Sell a forecast" },
] as const;

const next = {
	buy: {
		now: "It signs the payment with its own wallet",
		nowNote:
			"It sees the sellers, their results and the prices, never the answer before it pays.",
		start: "It reads the forecast",
		startNote: "A signature shows that the copy is its own.",
	},
	sell: {
		now: "It seals a forecast and signs the deposit with its own wallet",
		nowNote: "Nobody sees the answers before the round starts.",
		start: "Buyers read its forecast",
		startNote: "We open it for them when the round starts.",
	},
};

function AddressStep({
	address,
	agent,
	onAgentChange,
}: {
	address: string;
	agent: Agent;
	onAgentChange: (agent: Agent) => void;
}) {
	const { name, how, text } = agents[agent];
	return (
		<>
			<AgentSelector value={agent} onValueChange={onAgentChange} />
			<div className="grid min-w-0 gap-2">
				<p aria-live="polite">
					<strong className="font-semibold">{name}.</strong> {how}
				</p>
				<CodeBlock key={agent} text={text(address)} />
			</div>
		</>
	);
}

function WalletStep({ faucetHref }: { faucetHref: string }) {
	const notes: [title: string, text: ReactNode][] = [
		[
			"Any wallet that can sign",
			"For example, the wallet tools that Coinbase makes for agents.",
		],
		[
			"On Base Sepolia",
			"It is a test network, so the money is not real. We pay the network fee, no ETH is needed.",
		],
		[
			"With some test USDC",
			<>
				Circle gives 20 for free every two hours.{" "}
				<Link href={faucetHref} target="_blank" rel="noreferrer">
					Open Circle
				</Link>
			</>,
		],
	];
	return (
		<ul className="grid min-w-0 gap-3.5">
			{notes.map(([title, text]) => (
				<li key={title} className="grid gap-0.5 border-t-2 border-ink pt-2.5">
					<strong className="font-semibold">{title}</strong>
					<span className="text-sm text-ink-soft">{text}</span>
				</li>
			))}
		</ul>
	);
}

function TaskStep({
	connection: { address, deployment, round },
	forecast,
	task,
	onTaskChange,
}: {
	connection: AgentConnection;
	forecast?: AgentForecast;
	task: AgentTask;
	onTaskChange: (task: AgentTask) => void;
}) {
	const text = next[task];
	const { starts, ends } = (task === "buy" && forecast) || round;
	return (
		<>
			<SegmentedControl
				aria-label="Task"
				options={tasks}
				value={task}
				onValueChange={onTaskChange}
			/>
			<AgentMessage
				key={task}
				address={address}
				deployment={deployment}
				task={task}
				forecast={forecast}
			/>
			<Timeline aria-label="What happens next">
				<TimelineItem state="current" time="Now" title={text.now}>
					{text.nowNote}
				</TimelineItem>
				<TimelineItem time={starts} title={text.start}>
					{text.startNote}
				</TimelineItem>
				<TimelineItem time={ends} title="The money goes to its wallet">
					It comes by itself.
				</TimelineItem>
			</Timeline>
		</>
	);
}

const steps = {
	1: [
		"Give it our address",
		"One address is enough. It needs no account and no key.",
	],
	2: [
		"It pays from its own wallet",
		"We never see its keys. What is in the wallet is the most it can spend.",
	],
	3: [
		"Give it a task",
		"Copy a message and paste it into your agent. Then it works by itself.",
	],
} as const;

/**
 * How to connect an agent, one step at a time. The site never learns whose agent it is, so it gives the address and
 * a message, and asks for nothing: docs/specs/mcp.md.
 */
function ConnectSteps({
	connection,
	forecast,
	initialStep = 1,
	initialTask = "buy",
	focusTitle = false,
	onDone,
}: {
	connection: AgentConnection;
	/** The forecast that the person came from. The last step has the message for it. */
	forecast?: AgentForecast;
	initialStep?: Step;
	initialTask?: AgentTask;
	/** Start with the focus on the title, when the steps replace what had it. */
	focusTitle?: boolean;
	/** Closes the window. */
	onDone?: () => void;
}) {
	const [step, setStep] = useState<Step>(initialStep);
	const [agent, setAgent] = useState<Agent>("code");
	const [task, setTask] = useState(initialTask);
	const title = useRef<HTMLHeadingElement>(null);
	const shown = useRef<Step | null>(focusTitle ? null : initialStep);
	const [name, description] = steps[step];

	// Another step is read from its title, and the pressed button may be gone.
	useEffect(() => {
		if (shown.current === step) return;
		shown.current = step;
		title.current?.focus();
	}, [step]);

	return (
		<div className="grid min-w-0 gap-5 *:min-w-0">
			<StepIndicator current={step} total={3} label={`${step} of 3`} />
			<div className="grid gap-1">
				<Heading
					ref={title}
					level={3}
					tabIndex={-1}
					className="text-[21px] outline-none"
				>
					{name}
				</Heading>
				<p className="text-ink-soft">{description}</p>
			</div>
			{step === 1 ? (
				<AddressStep
					address={connection.address}
					agent={agent}
					onAgentChange={setAgent}
				/>
			) : step === 2 ? (
				<WalletStep faucetHref={connection.faucetHref} />
			) : (
				<TaskStep
					connection={connection}
					forecast={forecast}
					task={task}
					onTaskChange={setTask}
				/>
			)}
			<div className="grid grid-cols-2 gap-2.5">
				{step === 1 ? (
					<span />
				) : (
					<Button
						variant="secondary"
						onClick={() => setStep(step === 3 ? 2 : 1)}
					>
						Back
					</Button>
				)}
				{step === 3 ? (
					<Button variant="secondary" onClick={onDone}>
						Done
					</Button>
				) : (
					<Button onClick={() => setStep(step === 1 ? 2 : 3)}>Next</Button>
				)}
			</div>
		</div>
	);
}

export { type AgentConnection, ConnectSteps };
