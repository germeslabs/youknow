"use client";

import { useEffect, useRef, useState } from "react";
import { AgentAdded } from "#/widgets/ai-agents/agent-added";
import type { AgentTask } from "#/widgets/ai-agents/agent-message";
import { AgentSetup } from "#/widgets/ai-agents/agent-setup";
import type { Agent } from "#/widgets/ai-agents/agents";
import { DealNote } from "#/widgets/market/deal-note";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/ui/toast";
import { UiKitPage } from "./ui-kit-page";

const address = "https://example.invalid/api/mcp";
const deployment = {
	chainId: 84532,
	market: "0x000000000000000000000000000000000000dEaD",
	usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
} as const;
const sellers = {
	buy: {
		address: "0x4f1b81ce91e90c7c67f7987254b634e1fe03a2c8",
		title: "Plumb",
		detail: "Bought for 1.00",
	},
	sell: {
		address: "0x9b213f6c81d2a94b7e05c8f1d36a2b9e4c7077e0",
		title: "Your agent’s forecast",
		detail: "0 of 3 sold",
	},
};

function AiAgentsScreen() {
	const [agent, setAgent] = useState<Agent>("code");
	const [wallets, setWallets] = useState<Partial<Record<Agent, string>>>({});
	const [opened, setOpened] = useState(false);
	const [task, setTask] = useState<AgentTask>("buy");
	const [waiting, setWaiting] = useState(false);
	const [deals, setDeals] = useState<AgentTask[]>([]);
	const [note, setNote] = useState({ id: 0, text: "" });
	const page = useRef<HTMLDivElement>(null);
	const shown = useRef(opened);
	const wallet = wallets[agent];
	const say = (text: string) => setNote(({ id }) => ({ id: id + 1, text }));

	// The other page starts from its title.
	useEffect(() => {
		if (shown.current === opened) return;
		shown.current = opened;
		page.current?.querySelector("h2")?.focus();
	}, [opened]);

	function open() {
		setTask("buy");
		setWaiting(false);
		setDeals([]);
		setOpened(true);
	}

	return (
		<UiKitPage
			title="AI agents"
			description="Demo only. Replace the example addresses before using any command or message."
		>
			<div ref={page} className="grid min-w-0 gap-6 py-5">
				{opened && wallet ? (
					<>
						<AgentAdded
							level={2}
							agent={agent}
							wallet={wallet}
							balance={deals.includes("buy") ? "19.00" : "20.00"}
							address={address}
							deployment={deployment}
							round={{ start: "14:00", end: "14:55" }}
							task={task}
							onTaskChange={setTask}
							waiting={waiting}
							onCopied={() => {
								setWaiting(true);
								say("Copied. Paste it into your agent.");
							}}
							back={
								<BackLink asChild>
									<button type="button" onClick={() => setOpened(false)}>
										Set up an agent
									</button>
								</BackLink>
							}
							allDeals={
								<Button
									variant="secondary"
									onClick={() => say("My deals opens here on the site.")}
								>
									All its deals
								</Button>
							}
						>
							{deals.map((kind) => (
								<DealNote
									key={kind}
									paper="navy"
									{...sellers[kind]}
									value="12:35"
									caption="until 14:00"
								/>
							))}
						</AgentAdded>
						{waiting && !deals.includes(task) ? (
							<Button
								variant="outline"
								className="justify-self-start"
								onClick={() => {
									setDeals([...deals, task]);
									setWaiting(false);
								}}
							>
								Demo: the wallet makes a deal
							</Button>
						) : null}
					</>
				) : (
					<AgentSetup
						level={2}
						address={address}
						faucetHref="https://faucet.circle.com/"
						agent={agent}
						onAgentChange={setAgent}
						wallets={wallets}
						onAdd={(id, next) => {
							setWallets({ ...wallets, [id]: next });
							open();
						}}
						onOpen={open}
					/>
				)}
			</div>
			<Toast noteId={note.id} onDismiss={() => setNote({ ...note, text: "" })}>
				{note.text}
			</Toast>
		</UiKitPage>
	);
}

export { AiAgentsScreen };
