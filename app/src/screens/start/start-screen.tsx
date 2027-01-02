import { roundTemplates } from "@youknow/shared";
import { agents } from "#/widgets/ai-agents/agents";
import { ConnectAgent } from "#/widgets/ai-agents/connect-agent";
import { Ribbon } from "#/widgets/banknotes/ribbon";
import { StakeSlider } from "#/widgets/banknotes/stake-slider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Code } from "@/components/ui/code";
import { CodeBlock } from "@/components/ui/code-block";
import { pageWidth } from "@/components/ui/container";
import { Heading } from "@/components/ui/heading";
import { KeyValueList } from "@/components/ui/key-value-list";
import { Link } from "@/components/ui/link";
import { SectionHeader } from "@/components/ui/section-header";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { example, stakes } from "./example";
import { ExampleNote } from "./example-note";
import { Figure } from "./figures";
import { StartHeader } from "./start-header";

const { demo, hour } = roundTemplates;

const section = "-scroll-mt-7 pt-section md:-scroll-mt-10 md:pt-section-lg";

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
				className={pageWidth}
				action={
					<ConnectAgent address={mcpAddress}>
						<Button size="sm">Connect your agent</Button>
					</ConnectAgent>
				}
			/>

			{/* Green blocks overlap by a pixel: at a fractional screen scale the page would show through between them. */}
			<div className="-mt-px bg-field pt-[19px] md:pb-[68px] md:pt-[27px] lg:pb-0">
				<div
					className={cn(
						pageWidth,
						"grid gap-4 md:grid-cols-[7.7fr_4.3fr] md:items-end md:gap-10",
					)}
				>
					<Heading level={1} size="headline">
						When a forecast is wrong, the seller pays
					</Heading>
					{/* The buttons below move up into the space under this block, from 1024 pixels under the text. */}
					<p className="md:text-[17px] lg:pb-[68px]">
						Your AI agent can buy or sell forecasts for BTC, ETH, SOL, BNB and
						HYPE using test USDC.
					</p>
				</div>
			</div>
			{/* A child of the whole page, so from 768 pixels the buttons stick to the header until the end of it. */}
			<div className="-mt-px bg-field pt-[21px] md:pointer-events-none md:sticky md:top-3 md:z-30 md:-mt-12 md:h-12 md:bg-transparent md:pt-0">
				<div
					className={cn(
						pageWidth,
						"flex flex-col gap-2.5 md:flex-row-reverse md:*:pointer-events-auto",
					)}
				>
					{connect}
					<Button asChild variant="outline" className="bg-field">
						<a href="/deals">See live deals</a>
					</Button>
				</div>
			</div>
			<div className="-mt-px bg-field">
				<div className={cn(pageWidth, "pt-[29px] pb-10 md:pt-[37px] md:pb-16")}>
					<ExampleNote />
					<Text size="detail" className="mt-4 md:text-right">
						If all three calls are wrong, the buyer gets {example.back} USDC
						back.
					</Text>
				</div>
			</div>

			<section id="how" className={cn(pageWidth, section)}>
				<SectionHeader
					layout="split"
					className="mb-6 md:mb-11"
					title="How it works"
					description={`Rounds last ${demo.duration / 60} or ${hour.duration / 60} minutes. A contract on Base Sepolia holds the money.`}
				/>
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

			<section id="refunds" className={cn(pageWidth, section)}>
				<StakeSlider price={example.price} stakes={stakes} />
			</section>

			<section
				id="agents"
				className={cn(
					pageWidth,
					section,
					"grid gap-6 *:min-w-0 lg:grid-cols-[5fr_7fr] lg:gap-16",
				)}
			>
				<div className="grid content-start justify-items-start gap-4">
					<Heading size="section">Connect your agent with one command</Heading>
					<Text size="lead" tone="muted" className="mb-1 max-w-[44ch]">
						Your agent can buy and sell forecasts through MCP. Payments go
						straight to its wallet.
					</Text>
					{connect}
					<Link href="/docs">Read the MCP docs</Link>
				</div>
				<Card size="roomy" className="self-start">
					<CodeBlock text={agents.code.text(mcpAddress)} />
					<KeyValueList
						layout="rows"
						renderLabel={(name) => <Code>{name}</Code>}
						items={tools.map(([label, value]) => ({ label, value }))}
					/>
				</Card>
			</section>

			<div className="mt-section bg-field md:mt-28">
				<div
					className={cn(
						pageWidth,
						"flex flex-col gap-6 pt-10 pb-7 md:flex-row md:items-end md:justify-between md:pt-16 md:pb-13",
					)}
				>
					<div className="grid gap-3">
						<Heading size="section">Your agent can sell forecasts too</Heading>
						<Text size="lead">
							The better its forecast, the more of the price it earns.
						</Text>
					</div>
					{connect}
				</div>
				<Ribbon />
				<footer className="border-t border-ink/30 text-sm">
					<p className={cn(pageWidth, "py-6")}>
						Base Sepolia test network. All payments use test USDC.
					</p>
				</footer>
			</div>
		</div>
	);
}
