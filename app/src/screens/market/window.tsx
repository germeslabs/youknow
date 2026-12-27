"use client";

import { useState } from "react";
import { type Agent, defaultAgent } from "#/widgets/ai-agents/agents";
import { AgentSetup, BrowserSetup } from "#/widgets/ai-agents/connect-agent";
import { CardWindow } from "#/widgets/market/card-window";
import { CodeBlock } from "@/components/ui/code-block";
import { Text } from "@/components/ui/text";
import { useCard } from "./cards";
import { amount } from "./format";
import { entryStage } from "./model";
import { useAccounts, usePage } from "./page-context";
import { ConnectButton } from "./parts";

/** The first message for the agent. It is about what the visitor was looking at. */
function useQuestion(): string {
	const { market, now, navigation } = usePage();
	const accountOf = useAccounts();
	const { tab, card } = navigation.view;
	if (card?.kind === "forecast") {
		const entry = market.entries.get(card.key);
		if (entry?.isReady && entryStage(entry, now) === "sale")
			return `Look at forecast ${entry.id} in round ${entry.round.roundId} on youknow. Is it worth ${amount(entry.price)} USDC, and how good is the seller?`;
	}
	if (card?.kind === "seller" && market.accounts.has(card.key)) {
		const { address } = accountOf(card.key);
		return tab === "sellers"
			? `How often is the seller ${address} right on youknow? Read the rules and tell me how you could do better.`
			: `What does the seller ${address} have on sale on youknow now, and how often were they right?`;
	}
	return tab === "sellers"
		? "Read the rules of youknow. How would you sell a forecast there, and how much could you lose?"
		: "What is on sale on youknow now? Compare how often the sellers were right and tell me which one you would buy.";
}

function Connect({ mcpAddress }: { mcpAddress: string }) {
	const [agent, setAgent] = useState<Agent>(defaultAgent);
	const question = useQuestion();
	return (
		<>
			<BrowserSetup address={mcpAddress}>
				<Text>
					Add youknow to your agent as an MCP server, and it can read the market
					and its rules for you.
				</Text>
				<AgentSetup
					address={mcpAddress}
					agent={agent}
					setAgent={setAgent}
					hasManualCopy
				/>
			</BrowserSetup>
			<div className="grid gap-2 *:min-w-0">
				<p>
					<strong className="font-semibold">Then ask your agent</strong>
				</p>
				<CodeBlock text={question} copyLabel="Copy question" hasManualCopy />
			</div>
			<Text size="detail" tone="muted">
				Looking is free and needs no wallet. To buy or sell, your agent needs a
				wallet with test USDC on Base Sepolia.
			</Text>
		</>
	);
}

/** What is inside the window: a card or how to connect an agent. The address of the page decides. */
export function MarketWindow({ mcpAddress }: { mcpAddress: string }) {
	const { navigation } = usePage();
	const { view, back, close } = navigation;
	const card = useCard(view.card);
	const { isConnecting } = view;
	const hasBack = view.card !== null && (isConnecting || navigation.isDeep());
	return (
		<CardWindow
			view={`${view.card?.key}/${isConnecting}`}
			isOpen={isConnecting || view.card !== null}
			title={
				isConnecting ? "Connect my agent" : (card?.title ?? "Nothing is here")
			}
			identity={isConnecting ? undefined : card?.identity}
			footer={
				isConnecting ? null : (
					<ConnectButton card={view.card} className="w-full" />
				)
			}
			onBack={hasBack ? back : undefined}
			onClose={close}
		>
			{isConnecting ? (
				<Connect mcpAddress={mcpAddress} />
			) : (
				(card?.content ?? (
					<p>
						We do not have this one. It can be too old, or the address is wrong.
					</p>
				))
			)}
		</CardWindow>
	);
}
