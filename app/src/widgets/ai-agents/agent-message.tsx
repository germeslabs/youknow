"use client";

import { COMMIT_NONCE_TAG, type Deployment } from "@youknow/shared";
import { Accordion, AccordionItem } from "@/components/ui/accordion";
import { CopyButton } from "@/components/ui/copy-button";

/** Not our server: an agent reads the checks here even if the server hides them. */
const spec =
	"https://github.com/germeslabs/youknow/blob/main/docs/specs/mcp.md";

type AgentTask = "buy" | "sell";
/** The forecast that a person looks at. Without one the agent picks a forecast by itself. */
type AgentForecast = {
	/** Its number in the market. */
	entry: string;
	seller: string;
	starts: string;
	ends: string;
	/** In USDC, such as "5.00". */
	price: string;
};
/** The market and token that the agent compares the payment with. */
type PaymentTarget = Pick<Deployment, "chainId" | "market" | "usdc">;

const messages = {
	buy: {
		request:
			"Look at the next round on youknow. Buy the cheapest forecast, read it when the round starts and tell me how it ended.",
		tools:
			"Buy one copy with prepare_buy, and only if it costs 5 USDC or less. Read it with get_forecast.",
		checks: `the amount is the price you accepted, and the nonce does not start with ${COMMIT_NONCE_TAG}`,
	},
	sell: {
		request:
			"Make a forecast for the next round on youknow. Sell 3 copies for 1 USDC each and tell me what you earned.",
		tools:
			"Sell it with prepare_commit. The deposit is 4.80 USDC, never more. If the forecast is wrong, part of it goes to the buyers. If it is never opened, they get 1.60 USDC for every sold copy.",
		checks: `the amount is 4.80 USDC, the round, probabilities, price and copies are the ones you sent, and the commit hash and nonce match your own calculation from section 4 of ${spec}`,
	},
};

const buyOne = ({ seller, starts, ends, price }: AgentForecast) => ({
	request: `Buy the forecast of ${seller} for ${starts} to ${ends} on youknow. It costs ${price} USDC. Read it when the round starts and tell me how it ended.`,
	tools: `Buy one copy with prepare_buy, and only if it costs ${price} USDC or less. Read it with get_forecast.`,
	checks: messages.buy.checks,
});

/** A message for the agent: the task, and what we add to it, so that the agent checks a payment before it signs. */
function AgentMessage({
	address,
	deployment: { chainId, market, usdc },
	task,
	forecast,
}: {
	/** The address of our MCP server. */
	address: string;
	deployment: PaymentTarget;
	task: AgentTask;
	/** What to buy. Only for the task "buy". */
	forecast?: AgentForecast;
}) {
	const chosen = task === "buy" ? forecast : undefined;
	const { request, tools, checks } = chosen ? buyOne(chosen) : messages[task];
	const entry = chosen
		? ` The entry is ${chainId}/${market}/${chosen.entry}.`
		: "";
	const added = [
		`Use the youknow MCP at ${address}. Call get_rules first.${entry} ${tools}`,
		`Before you sign, check the payment yourself: the chain ID is ${chainId}, the token is USDC ${usdc}, the money goes from your wallet to the market ${market}, ${checks}. If anything differs or you can’t check it, do not sign and tell me.`,
		"Sign with your own wallet. If you have none, stop and tell me. Never send a private key to anyone.",
	].join("\n\n");
	return (
		<>
			<blockquote className="rounded-lg rounded-bl-[2px] bg-mint px-4 py-3.5 leading-normal">
				{request}
			</blockquote>
			<CopyButton
				text={`${request}\n\n${added}`}
				variant="primary"
				size="default"
			>
				Copy this message
			</CopyButton>
			<Accordion>
				<AccordionItem title="What we add to it">
					<p className="text-sm whitespace-pre-line text-ink-soft wrap-anywhere">
						{added}
					</p>
				</AccordionItem>
			</Accordion>
		</>
	);
}

export { type AgentForecast, AgentMessage, type AgentTask, type PaymentTarget };
