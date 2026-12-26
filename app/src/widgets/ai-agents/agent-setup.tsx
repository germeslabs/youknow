"use client";

import { AddressDisplay, IntegrationLogo } from "#/features/product-display";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CodeBlock } from "@/components/ui/code-block";
import { Icon } from "@/components/ui/icon";
import { Link } from "@/components/ui/link";
import { AgentSelector } from "./agent-selector";
import { AgentWalletForm } from "./agent-wallet-form";
import { type Agent, agentIds, agents } from "./agents";
import { Columns, Lead } from "./layout";

/**
 * How to connect an agent: our address, a wallet of its own, and the public address of that wallet.
 * The site can't know that an agent has connected. It only reads what a wallet does.
 */
function AgentSetup({
	address,
	faucetHref,
	agent,
	onAgentChange,
	wallets = {},
	onAdd,
	onOpen,
	level = 1,
}: {
	/** The address of our MCP server. */
	address: string;
	/** Where a person gets free test USDC. */
	faucetHref: string;
	agent: Agent;
	onAgentChange: (agent: Agent) => void;
	/** The wallets that are already followed here. */
	wallets?: Partial<Record<Agent, string>>;
	onAdd: (agent: Agent, wallet: string) => void;
	/** Opens the page of an agent that is already added. */
	onOpen: (agent: Agent) => void;
	/** Level of the page title. The sections get the next one. */
	level?: 1 | 2;
}) {
	const { name, mark, how, text } = agents[agent];
	const wallet = wallets[agent];
	const section = level === 1 ? 2 : 3;
	return (
		<div className="grid min-w-0 gap-10 text-ink md:gap-14">
			<Lead level={level} title="Connect your agent">
				It buys and sells forecasts by itself, from a wallet of its own. You
				don’t log in here, and it can’t touch your wallet.
			</Lead>
			<section className="grid min-w-0 gap-6">
				<Lead level={section} number={1} title="Give it our address">
					One address is enough. It needs no account and no key.
				</Lead>
				<AgentSelector
					value={agent}
					onValueChange={onAgentChange}
					added={agentIds.filter((id) => wallets[id])}
				/>
				<Card className="gap-3 md:p-7">
					<p aria-live="polite">
						<strong className="font-semibold">{name}.</strong> {how}
					</p>
					<CodeBlock key={agent} text={text(address)} />
				</Card>
			</section>
			<section className="grid min-w-0 gap-6">
				<Lead level={section} number={2} title="Give it a wallet">
					A new one, only for the agent. What you put in is the most it can
					lose.
				</Lead>
				<Columns
					items={[
						{
							current: true,
							title: "Create a wallet",
							text: "The agent must be able to sign with it, for example through the wallet tools of Coinbase.",
						},
						{
							current: true,
							title: "Choose Base Sepolia",
							text: "It is a test network, so the money is not real. We pay the network fee, no ETH is needed.",
						},
						{
							current: true,
							title: "Put in some test USDC",
							text: (
								<>
									Circle gives 20 for free every two hours.{" "}
									<Link href={faucetHref} target="_blank" rel="noreferrer">
										Open Circle
									</Link>
								</>
							),
						},
					]}
				/>
			</section>
			<section className="grid min-w-0 gap-6">
				<Lead level={section} number={3} title="Follow it here">
					Paste the address of that wallet. We only look at it: its deals are
					public.
				</Lead>
				<Card>
					{wallet ? (
						<>
							<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
								<span className="flex min-w-0 flex-wrap items-center gap-2">
									<IntegrationLogo name={mark} label="" />
									<strong className="font-semibold">{name}</strong>
									<span className="text-sm text-ink-soft">
										<AddressDisplay address={wallet} compact />
									</span>
								</span>
								<span className="flex items-center gap-1.5 text-good">
									<Icon name="check" className="size-4" /> Added
								</span>
							</div>
							<Button
								className="md:justify-self-start"
								onClick={() => onOpen(agent)}
							>
								Send it a message
							</Button>
						</>
					) : (
						<AgentWalletForm
							key={agent}
							name={name}
							onAdd={(next) => onAdd(agent, next)}
						/>
					)}
				</Card>
			</section>
		</div>
	);
}

export { AgentSetup };
