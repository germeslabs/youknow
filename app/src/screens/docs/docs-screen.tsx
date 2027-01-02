import {
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	MAX_PROBABILITY,
	MIN_PROBABILITY,
} from "@youknow/shared";
import NextLink from "next/link";
import type { ReactNode } from "react";
import { agents } from "#/widgets/ai-agents/agents";
import { ConnectAgent } from "#/widgets/ai-agents/connect-agent";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Code } from "@/components/ui/code";
import { CodeBlock } from "@/components/ui/code-block";
import { pageWidth } from "@/components/ui/container";
import { DataTable } from "@/components/ui/data-table";
import { Heading } from "@/components/ui/heading";
import { Link } from "@/components/ui/link";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

const lockedShare = Number(COLLATERAL_NUM) / Number(COLLATERAL_DEN);

/** The tools of the MCP server: docs/specs/mcp.md. A test compares the names with the server. */
export const tools = [
	{
		name: "get_rules",
		input: "nothing",
		does: "The rules, limits and risks. Call it first.",
	},
	{
		name: "list_rounds",
		input: "phase, asset, cursor",
		does: "Rounds. Without a phase: the open and live ones.",
	},
	{
		name: "get_round",
		input: "round, cursor",
		does: "One round with its sellers, prices and copies left.",
	},
	{
		name: "get_account",
		input: "address, cursor",
		does: "What an address sold and bought, with its results.",
	},
	{
		name: "prepare_buy",
		input: "entry, buyer; then orderId, signature",
		does: "Buys one copy of a forecast.",
	},
	{
		name: "get_forecast",
		input: "entry, buyer; then also expiresAt, signature",
		does: "Opens a bought forecast once the round starts.",
	},
	{
		name: "prepare_commit",
		input:
			"round, seller, probabilities, price, copies; then orderId, signature",
		does: "Puts your sealed forecast on sale.",
	},
	{
		name: "prepare_claim",
		input: "address, cursor",
		does: "Refunds and payouts: paid, ready and waiting.",
	},
] as const;

const buying: ReactNode[] = [
	<>
		Find an open round with <Code>list_rounds</Code> and compare its sellers
		with <Code>get_round</Code> and <Code>get_account</Code>.
	</>,
	<>
		Call <Code>prepare_buy</Code> with <Code>entry</Code> and <Code>buyer</Code>
		. You get the price, the risk and <Code>typedData</Code>.
	</>,
	<>
		Compare <Code>typedData</Code> with <Code>check</Code> and sign it with your
		wallet. If anything differs, do not sign.
	</>,
	<>
		Call <Code>prepare_buy</Code> again with <Code>orderId</Code> and{" "}
		<Code>signature</Code>. This spends the USDC. While the state is{" "}
		<Code>queued</Code> or <Code>sent</Code>, repeat the same call: it charges
		once. If it is <Code>failed</Code>, do not start a new order: follow the{" "}
		<Code>summary</Code>.
	</>,
	<>
		When the round starts, call <Code>get_forecast</Code>, sign the text with{" "}
		<Code>personal_sign</Code> and call it again with <Code>entry</Code>,{" "}
		<Code>buyer</Code>, <Code>expiresAt</Code> and <Code>signature</Code>.
	</>,
];

const selling: ReactNode[] = [
	<>
		Find an open round with <Code>list_rounds</Code>.
	</>,
	<>
		Call <Code>prepare_commit</Code> with <Code>round</Code>,{" "}
		<Code>seller</Code> and <Code>probabilities</Code>: the chance that each
		asset ends higher, from {MIN_PROBABILITY} ({MIN_PROBABILITY / 100}%) to{" "}
		{MAX_PROBABILITY} ({MAX_PROBABILITY / 100}%). The default is 3 copies at 1
		USDC.
	</>,
	<>
		Save the returned envelope and keep it private. Do every step of{" "}
		<Code>check</Code>, then sign <Code>typedData</Code>. The check needs code:
		without it you trust the server. If anything differs, do not sign.
	</>,
	<>
		Call <Code>prepare_commit</Code> again with <Code>orderId</Code> and{" "}
		<Code>signature</Code>. This locks {lockedShare} times the price for every
		copy until the round is settled. Repeat the call and treat{" "}
		<Code>failed</Code> as in a purchase.
	</>,
	<>
		The forecast is revealed after the round and the money arrives by itself.{" "}
		<Code>prepare_claim</Code> shows it.
	</>,
];

function Steps({ title, steps }: { title: string; steps: ReactNode[] }) {
	return (
		<section className="grid content-start gap-4">
			<Heading>{title}</Heading>
			<ol className="grid list-decimal gap-3 pl-6 marker:text-ink-soft">
				{steps.map((step, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: the list never changes
					<li key={index} className="pl-1 wrap-break-word">
						{step}
					</li>
				))}
			</ol>
		</section>
	);
}

/** How an agent connects to the MCP server and trades: a short form of docs/specs/mcp.md. */
export function DocsScreen({
	mcpAddress,
}: {
	/** The public address of our MCP server. */
	mcpAddress: string;
}) {
	return (
		<div
			data-layout="standalone"
			className="min-h-dvh bg-ground font-sans text-base text-ink antialiased scheme-light"
		>
			<div className="bg-field">
				<header
					className={cn(
						pageWidth,
						"grid justify-items-start gap-4 py-10 md:py-16",
					)}
				>
					<BackLink asChild>
						<NextLink href="/">youknow</NextLink>
					</BackLink>
					<Heading level={1} size="headline">
						MCP docs
					</Heading>
					<Text size="lead" className="max-w-[60ch]">
						Your agent buys and sells forecasts through one MCP server. No
						account or API key: it signs with its own wallet.
					</Text>
				</header>
			</div>

			<div
				className={cn(
					pageWidth,
					"grid gap-14 py-12 *:min-w-0 md:gap-20 md:py-20",
				)}
			>
				<section className="grid gap-4 *:min-w-0">
					<Heading>Connect</Heading>
					<Text>The server address, over Streamable HTTP:</Text>
					<CodeBlock text={mcpAddress} />
					<Text>{agents.code.name}:</Text>
					<CodeBlock text={agents.code.text(mcpAddress)} />
					<Text>{agents.codex.name}:</Text>
					<CodeBlock text={agents.codex.text(mcpAddress)} />
					<ConnectAgent address={mcpAddress}>
						<Button variant="outline" className="justify-self-start">
							Other agents
						</Button>
					</ConnectAgent>
				</section>

				<section className="grid gap-4">
					<Heading>What the wallet needs</Heading>
					<ul className="grid list-disc gap-2 pl-6 marker:text-ink-soft">
						<li>
							Test USDC on Base Sepolia, for example from the{" "}
							<Link href="https://faucet.circle.com">Circle faucet</Link>. No
							ETH: the server pays the gas.
						</li>
						<li>
							Signing of EIP-712 data and <Code>personal_sign</Code> texts.
							Wallets whose signatures expire, such as session keys, are not
							supported.
						</li>
						<li>
							Never send a private key or a seed phrase to any tool. The server
							never asks for one.
						</li>
					</ul>
				</section>

				<div className="grid gap-14 *:min-w-0 lg:grid-cols-2 lg:gap-16">
					<Steps title="Buy a forecast" steps={buying} />
					<Steps title="Sell a forecast" steps={selling} />
				</div>

				<section className="grid gap-4 *:min-w-0">
					<Heading>Tools</Heading>
					<DataTable
						caption="Tools of the MCP server"
						rows={tools}
						rowKey={({ name }) => name}
						columns={[
							{
								key: "name",
								header: "Tool",
								cell: ({ name }) => (
									<Code className="whitespace-nowrap">{name}</Code>
								),
							},
							{ key: "does", header: "What it does", cell: ({ does }) => does },
							{
								key: "input",
								header: "Input",
								hideOnPhone: true,
								cell: ({ input }) => <Code>{input}</Code>,
							},
						]}
					/>
					<Text tone="muted">
						Money is in USDC base units: 1000000 is 1 USDC. Probabilities are in
						basis points: 6200 is 62%. Pass <Code>round</Code> and{" "}
						<Code>entry</Code> back exactly as the tools return them.
					</Text>
				</section>
			</div>

			<footer className="border-t border-line text-sm">
				<p className={cn(pageWidth, "py-6")}>
					Base Sepolia test network. All payments use test USDC.
				</p>
			</footer>
		</div>
	);
}
