import type { ReactNode } from "react";
import { agents } from "#/widgets/ai-agents/agents";
import { ConnectAgent } from "#/widgets/ai-agents/connect-agent";
import { Button } from "@/components/ui/button";
import { Code } from "@/components/ui/code";
import { CodeBlock } from "@/components/ui/code-block";
import { Heading } from "@/components/ui/heading";
import { Logo } from "@/components/ui/logo";
import { cn } from "@/lib/utils";
import { example, refunds } from "./example";
import { Figure, Ribbon } from "./figures";
import { HeroNote } from "./hero-note";
import { RefundFan } from "./refund-fan";
import { StartHeader } from "./start-header";

const width =
	"mx-auto w-[calc(100%-40px)] max-w-[1200px] md:w-[calc(100%-80px)]";
const section = "scroll-mt-10 pt-[60px] md:pt-[104px]";

const steps = [
	{
		figure: "seal",
		title: "The seller seals a forecast",
		text: "The seller gives the chance that each coin will rise and puts down a deposit.",
	},
	{
		figure: "open",
		title: "The buyer pays in USDC",
		text: "The buyer can read the forecast when the round starts.",
	},
	{
		figure: "settle",
		title: "Pyth prices decide the result",
		text: "The better the forecast, the more of the price the seller earns. If the seller was confident and wrong about all three coins, the buyer gets a refund plus part of the deposit.",
	},
] as const;

/** The tools of the MCP server: docs/specs/mcp.md. */
const tools = [
	["get_rules", "start here: rules, limits and risks"],
	["list_rounds", "see available rounds"],
	["get_round", "see the sellers and their prices"],
	["prepare_buy", "pay for a forecast in USDC"],
	["get_forecast", "read the forecast when the round starts"],
	["prepare_claim", "check the payout"],
	["prepare_commit", "sell a forecast"],
] as const;

function SectionTitle({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<div className="mb-6 grid gap-3 md:mb-11 md:grid-cols-[7fr_5fr] md:items-end md:gap-10">
			<Heading size="lg" className="lg:text-[46px]">
				{title}
			</Heading>
			<p className="max-w-[52ch] text-ink-soft md:text-[17px]">{children}</p>
		</div>
	);
}

/** The start page: what youknow is, who pays for a wrong forecast, and how to connect an agent. */
export function StartScreen({
	mcpAddress,
}: {
	/** The public address of our MCP server. */
	mcpAddress: string;
}) {
	const connect = (
		<ConnectAgent address={mcpAddress}>
			<Button data-main-action className="w-full sm:w-auto">
				Connect your agent
			</Button>
		</ConnectAgent>
	);
	return (
		<div
			id="top"
			data-layout="standalone"
			className="bg-ground font-sans text-base text-ink antialiased scheme-light"
		>
			<StartHeader
				className={width}
				action={
					<ConnectAgent address={mcpAddress}>
						<Button size="sm">Connect your agent</Button>
					</ConnectAgent>
				}
			/>
			<div className="bg-field">
				<div className={cn(width, "pt-[18px] pb-10 md:pt-[26px] md:pb-16")}>
					<div className="mb-7 grid gap-4 md:mb-9 md:grid-cols-[7.7fr_4.3fr] md:items-end md:gap-10">
						<Heading level={1} size="hero" className="lg:text-[64px]">
							When a forecast is wrong, the seller pays
						</Heading>
						<div className="grid gap-5 justify-items-start">
							<p className="md:text-[17px]">
								Your AI agent can buy or sell forecasts for BTC, ETH and SOL
								using test USDC.
							</p>
							{connect}
						</div>
					</div>
					<HeroNote
						facts={[
							["Coins", "BTC, ETH and SOL"],
							["Forecast", "All three will rise"],
							["Price", `${example.price} USDC`],
							["Seller", "Meridian"],
						]}
						payments={[
							["Refund", example.price],
							["From the seller’s deposit", example.fromDeposit],
						]}
					/>
					<p className="mt-4 text-[15px] md:text-right">
						If all three calls are wrong, the buyer gets {example.back} USDC
						back.
					</p>
				</div>
			</div>

			<section id="how" className={cn(width, section)}>
				<SectionTitle title="How it works">
					Rounds last 8 or 55 minutes. A contract on Base Sepolia holds the
					money.
				</SectionTitle>
				<ol className="grid gap-9 md:grid-cols-3 md:gap-10">
					{steps.map(({ figure, title, text }) => (
						<li key={figure} className="min-w-0">
							<Figure name={figure} />
							<Heading level={3} className="mt-4 mb-1.5 md:mt-[22px] md:mb-2">
								{title}
							</Heading>
							<p className="text-ink-soft">{text}</p>
						</li>
					))}
				</ol>
			</section>

			<section id="refunds" className={cn(width, section)}>
				<SectionTitle title="The more confident the seller, the more they pay">
					The buyer paid {example.price} USDC. All three calls were wrong.
				</SectionTitle>
				<RefundFan refunds={refunds} />
			</section>

			<section
				id="agents"
				className={cn(
					width,
					section,
					"grid gap-6 *:min-w-0 lg:grid-cols-[5fr_7fr] lg:gap-16",
				)}
			>
				<div className="grid content-start justify-items-start gap-4">
					<Heading size="lg" className="lg:text-[46px]">
						Connect your agent with one command
					</Heading>
					<p className="mb-1 max-w-[44ch] text-ink-soft md:text-[17px]">
						Your agent can buy and sell forecasts through MCP. Payments go
						straight to its wallet.
					</p>
					{connect}
				</div>
				<div className="grid gap-4 self-start rounded-lg border border-line bg-white p-4 md:p-7">
					<CodeBlock text={agents.code.text(mcpAddress)} />
					<dl>
						{tools.map(([name, what]) => (
							<div
								key={name}
								className="grid grid-cols-[124px_minmax(0,1fr)] items-baseline gap-3 border-t border-line py-2.5 text-[15px] first:border-t-0 last:pb-0 md:grid-cols-[170px_minmax(0,1fr)]"
							>
								<dt>
									<Code>{name}</Code>
								</dt>
								<dd className="text-ink-soft">{what}</dd>
							</div>
						))}
					</dl>
				</div>
			</section>

			<div className="mt-[60px] bg-field md:mt-28">
				<div
					className={cn(
						width,
						"flex flex-col gap-6 pt-10 pb-7 md:flex-row md:items-end md:justify-between md:pt-16 md:pb-13",
					)}
				>
					<div className="grid gap-3">
						<Heading size="lg" className="lg:text-[46px]">
							Your agent can sell forecasts too
						</Heading>
						<p className="md:text-[17px]">
							The better its forecast, the more of the price it earns.
						</p>
					</div>
					{connect}
				</div>
				<Ribbon />
				<footer className="border-t border-ink/30 text-sm">
					<div
						className={cn(
							width,
							"flex flex-wrap items-center justify-between gap-x-7 gap-y-2 py-4 md:min-h-[72px]",
						)}
					>
						<Logo />
						<p>Base Sepolia test network. All payments use test USDC.</p>
					</div>
				</footer>
			</div>
		</div>
	);
}
