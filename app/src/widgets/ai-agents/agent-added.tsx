"use client";

import { Children, type ReactNode } from "react";
import {
	AddressDisplay,
	CurrencyAmount,
	IntegrationLogo,
} from "#/features/product-display";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Spinner } from "@/components/ui/spinner";
import { Timeline, TimelineItem } from "@/components/ui/timeline";
import {
	AgentMessage,
	type AgentTask,
	type PaymentTarget,
} from "./agent-message";
import { type Agent, agents } from "./agents";
import { Columns } from "./layout";

const tasks = [
	{ value: "buy", label: "Buy a forecast" },
	{ value: "sell", label: "Sell a forecast" },
] as const;

const words = {
	buy: {
		signs: "It picks a forecast and signs the payment",
		sees: "It sees the sellers, their results and the prices, never the answer before it pays.",
		start: "It reads the forecast",
		startNote: "A signature shows that the copy is its own.",
	},
	sell: {
		signs: "It seals a forecast and signs the deposit",
		sees: "It sees the prices and the rules. The answers stay sealed until the start.",
		start: "Buyers read its forecast",
		startNote: "We open it when the hour starts.",
	},
};

/** The page of an agent whose wallet is followed here: a message for it, and the deals of the wallet. */
function AgentAdded({
	agent,
	wallet,
	balance,
	address,
	deployment,
	round,
	task,
	onTaskChange,
	waiting = false,
	onCopied,
	back,
	allDeals,
	level = 1,
	children,
}: {
	agent: Agent;
	/** The public address of the agent's wallet. */
	wallet: string;
	/** USDC in that wallet, such as "20.00". */
	balance: string;
	/** The address of our MCP server. */
	address: string;
	deployment: PaymentTarget;
	/** The next round: when it starts and ends. */
	round: { start: string; end: string };
	task: AgentTask;
	onTaskChange: (task: AgentTask) => void;
	/** The message was copied and no new deal of the wallet has come since. */
	waiting?: boolean;
	onCopied?: () => void;
	/** The way back to the setup. */
	back?: ReactNode;
	/** A link to all deals of the wallet. Shown under the deals. */
	allDeals?: ReactNode;
	/** Level of the page title. The sections get the next one. */
	level?: 1 | 2;
	/** Running deals of the wallet. Leave out while there are none. */
	children?: ReactNode;
}) {
	const { name, mark } = agents[agent];
	const section = level === 1 ? 2 : 3;
	const text = words[task];
	const hasDeals = Children.toArray(children).length > 0;
	return (
		<div className="grid min-w-0 gap-10 text-ink md:gap-14">
			<header className="grid min-w-0 justify-items-start gap-5 md:gap-8">
				{back}
				<div className="flex min-w-0 items-start gap-3.5 md:items-center md:gap-5">
					<span className="grid size-12 shrink-0 place-content-center rounded-full border border-line bg-white md:size-16">
						<IntegrationLogo
							name={mark}
							label=""
							className="size-[26px] md:size-[34px]"
						/>
					</span>
					<div className="grid min-w-0 gap-1.5">
						<Heading level={level} size="lg" tabIndex={-1}>
							{name} is added
						</Heading>
						<p className="text-ink-soft">
							<CurrencyAmount value={balance} /> in its wallet{" "}
							<AddressDisplay address={wallet} compact />.{" "}
							{hasDeals
								? "Give it the next task any time."
								: "It only needs a task now."}
						</p>
					</div>
				</div>
			</header>
			<div className="grid min-w-0 gap-5 md:grid-cols-2">
				<Card asChild>
					<section>
						<Heading level={section}>What should it do?</Heading>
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
							intent={task}
							onCopied={onCopied}
						/>
						<p className="text-sm text-ink-soft">
							Paste it into {agent === "other" ? "your agent" : name}. It works
							for the next hour, {round.start} to {round.end}.
						</p>
					</section>
				</Card>
				<Card asChild>
					<section aria-live="polite">
						<Heading level={section}>
							{hasDeals
								? "What it is doing"
								: waiting
									? "Waiting for its first deal"
									: "Then you see it here"}
						</Heading>
						{hasDeals ? (
							<>
								{children}
								{waiting ? (
									<p className="flex items-center gap-2 text-sm text-ink-soft">
										<Spinner /> Waiting for its next deal
									</p>
								) : null}
								{allDeals}
							</>
						) : (
							<>
								<Timeline>
									<TimelineItem
										state={waiting ? "completed" : "upcoming"}
										title="You copy the message"
									/>
									<TimelineItem
										state={waiting ? "current" : "upcoming"}
										title={`You paste it into ${agent === "other" ? "your agent" : name}`}
									/>
									<TimelineItem title={text.signs} />
									<TimelineItem title="The deal shows up here, usually within a minute" />
								</Timeline>
								{waiting ? (
									<p className="flex items-start gap-2.5 text-sm text-ink-soft">
										<Spinner />
										We only look at its wallet, so nothing changes here until it
										signs.
									</p>
								) : (
									<p className="text-sm text-ink-soft">{text.sees}</p>
								)}
							</>
						)}
					</section>
				</Card>
			</div>
			<section className="grid min-w-0 gap-4">
				<Heading level={section}>What happens next</Heading>
				<Columns
					items={[
						{
							current: true,
							time: "Now",
							title: "It signs with its own wallet",
							text: "We send the payment to the contract. The agent never gives us a key.",
						},
						{ time: round.start, title: text.start, text: text.startNote },
						{
							time: round.end,
							title: "The money comes by itself",
							text: "Straight to the agent’s wallet.",
						},
					]}
				/>
			</section>
		</div>
	);
}

export { AgentAdded };
