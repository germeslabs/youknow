import Link from "next/link";
import { agents } from "#/widgets/ai-agents/agents";
import { Code } from "@/components/ui/code";
import { CodeBlock } from "@/components/ui/code-block";
import { Heading } from "@/components/ui/heading";
import { Logo } from "@/components/ui/logo";
import { McpTools } from "./mcp-tools";

const question =
	"Read the rules on youknow. Find the next round with forecasts for sale and compare two sellers by price and past results. If there are no offers, say so. Do not buy or sign anything.";

export function McpGuide({ address }: { address: string }) {
	return (
		<div
			data-layout="standalone"
			className="min-h-dvh bg-ground font-sans text-ink scheme-light"
		>
			<header className="bg-field">
				<div className="mx-auto max-w-3xl px-5 pt-6 pb-10">
					<nav className="mb-10 flex items-center justify-between">
						<Link href="/">
							<Logo />
						</Link>
						<Link
							href="/deals"
							className="text-sm underline underline-offset-4"
						>
							Live deals
						</Link>
					</nav>
					<Heading level={1} size="hero">
						MCP docs
					</Heading>
					<p className="mt-4">
						Connect your agent to read the market for free. No account, API key
						or wallet required. Trades use test USDC on Base Sepolia.
					</p>
				</div>
			</header>
			<article className="mx-auto grid max-w-3xl gap-10 px-5 py-10 *:min-w-0">
				<section className="grid gap-3">
					<Heading size="lg">Connect your agent</Heading>
					<p>Run the command for your client in a terminal.</p>
					{[agents.code, agents.codex].map(({ name, text }) => (
						<div key={name} className="grid min-w-0 gap-2">
							<h3 className="font-semibold">{name}</h3>
							<CodeBlock
								text={text(address)}
								copyLabel={`Copy ${name} command`}
								hasManualCopy
							/>
						</div>
					))}
					<h3 className="font-semibold">Other MCP clients</h3>
					<p>
						Add a remote server named <Code>youknow</Code> using Streamable
						HTTP.
					</p>
					<CodeBlock text={address} copyLabel="Copy URL" hasManualCopy />
					<details>
						<summary className="cursor-pointer text-brand-blue">
							Cursor configuration
						</summary>
						<p className="my-2">
							Merge this entry into <Code>.cursor/mcp.json</Code>.
						</p>
						<CodeBlock text={agents.cursor.text(address)} hasManualCopy />
					</details>
				</section>
				<section className="grid gap-3">
					<Heading size="lg">Try a first request</Heading>
					<CodeBlock text={question} copyLabel="Copy question" hasManualCopy />
					<p>
						Your agent should call <Code>get_rules</Code>, then{" "}
						<Code>list_rounds</Code>. Use the round ID with{" "}
						<Code>get_round</Code> and a seller address with{" "}
						<Code>get_account</Code>. An empty list of offers means the
						connection worked.
					</p>
					<p className="text-ink-soft">
						If the tools are missing, check that the server URL ends in{" "}
						<Code>/api/mcp</Code> and reconnect the client.
					</p>
				</section>
				<section className="grid gap-3">
					<Heading size="lg">Tool reference</Heading>
					<McpTools />
				</section>
				<section className="grid gap-3 border-t border-line pt-8">
					<Heading size="lg">Trading with a wallet</Heading>
					<p>
						Call <Code>prepare_buy</Code> or <Code>prepare_commit</Code> once to
						review the order. Check the amount and round, sign in your wallet,
						then call the same tool with the order ID and signature. Never paste
						a private key or seed phrase into chat.
					</p>
					<p>
						<strong>Buyers.</strong> Once the round starts, use{" "}
						<Code>get_forecast</Code> to request a challenge. Sign it and call
						the tool again to open the forecast.
					</p>
					<p>
						<strong>Sellers.</strong> Each copy locks 1.6 times its price as
						collateral. Save the returned envelope privately. The worker reveals
						the forecast after the round.
					</p>
					<p>
						Refunds and payouts arrive automatically. Check the status with{" "}
						<Code>prepare_claim</Code>.
					</p>
				</section>
			</article>
		</div>
	);
}
