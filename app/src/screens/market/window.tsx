"use client";

import { useEffect, useRef, useState } from "react";
import type { Agent } from "#/widgets/ai-agents/agents";
import { AgentSetup } from "#/widgets/ai-agents/connect-agent";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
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
		if (entry && entryStage(entry, now) === "sale")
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
	const [agent, setAgent] = useState<Agent>("code");
	const question = useQuestion();
	return (
		<>
			<AgentSetup address={mcpAddress} agent={agent} setAgent={setAgent} />
			<div className="grid gap-2 *:min-w-0">
				<p>
					<strong className="font-semibold">Then ask your agent</strong>
				</p>
				<CodeBlock text={question} copyLabel="Copy question" />
			</div>
			<Text size="detail" tone="muted">
				Looking is free and needs no wallet. To buy or sell, your agent needs a
				wallet with test USDC on Base Sepolia.
			</Text>
		</>
	);
}

/** One window for a card and for connecting an agent: from the right, on a phone from the bottom. */
export function CardWindow({ mcpAddress }: { mcpAddress: string }) {
	const { navigation } = usePage();
	const { view, back, close } = navigation;
	const card = useCard(view.card);
	const content = useRef<HTMLDivElement>(null);
	const key = `${view.card?.key}/${view.isConnecting}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another card starts at its top.
	useEffect(() => {
		if (content.current) content.current.scrollTop = 0;
	}, [key]);
	const isOpen = view.isConnecting || view.card !== null;
	const hasBack =
		view.card !== null && (view.isConnecting || navigation.isDeep());
	return (
		<Dialog open={isOpen} onOpenChange={(open) => open || close()}>
			<DialogContent
				ref={content}
				title={
					view.isConnecting
						? "Connect my agent"
						: (card?.title ?? "Nothing is here")
				}
				description={view.isConnecting ? undefined : card?.description}
				mark={view.isConnecting ? undefined : card?.mark}
				className="gap-5 md:top-0 md:right-0 md:bottom-0 md:left-auto md:h-dvh md:max-h-none md:w-[480px] md:max-w-full md:translate-none md:rounded-none md:px-7 md:data-[state=open]:slide-in-from-right-8"
			>
				{hasBack ? (
					<Button
						variant="link"
						size="sm"
						className="-order-1 -mt-2 -mb-3 justify-self-start"
						onClick={back}
					>
						<Icon name="arrow-left" />
						Back
					</Button>
				) : null}
				{view.isConnecting ? (
					<Connect mcpAddress={mcpAddress} />
				) : (
					<>
						{card?.content ?? (
							<p>
								We do not have this one. It can be too old, or the address is
								wrong.
							</p>
						)}
						<ConnectButton card={view.card} className="w-full" isMain={false} />
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
