"use client";

import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Text } from "@/components/ui/text";
import { AgentSelector } from "./agent-selector";
import { type Agent, agents, defaultAgent } from "./agents";
import { connectWebMcp } from "./webmcp";

/** Mounted only inside the open connection window, shared by the landing and the market. */
export function BrowserSetup({
	address,
	children,
}: {
	address: string;
	children: ReactNode;
}) {
	const [state, setState] = useState<"pending" | "ready" | "manual">("pending");
	useEffect(() => {
		if (state !== "pending") return;
		const registration = connectWebMcp();
		if (!registration) {
			setState("manual");
			return;
		}
		let active = true;
		registration.then((ready) => {
			if (active) setState(ready ? "ready" : "manual");
		});
		return () => {
			active = false;
		};
	}, [state]);

	if (state === "manual") return children;
	return (
		<>
			<Text role="status">
				{state === "pending"
					? "Setting up market tools in this tab…"
					: "Market tools are ready in this tab. Your browser agent can read the rules, rounds and account history. Keep this page open."}
			</Text>
			<AgentLink agent={defaultAgent} address={address} />
			<Button variant="outline" onClick={() => setState("manual")}>
				Set up another agent
			</Button>
		</>
	);
}

export function ConnectAgent({
	address,
	children,
}: {
	/** The address of our MCP server. */
	address: string;
	/** The button that opens the window. */
	children: ReactElement;
}) {
	const [agent, setAgent] = useState<Agent>(defaultAgent);
	return (
		<Dialog>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent title="Connect your agent" size="wide">
				<BrowserSetup address={address}>
					<AgentSetup address={address} agent={agent} setAgent={setAgent} />
				</BrowserSetup>
			</DialogContent>
		</Dialog>
	);
}

function AgentLink({ agent, address }: { agent: Agent; address: string }) {
	const { link } = agents[agent];
	if (!link) return null;
	const href = link.href(address);
	return (
		<div className="grid gap-2 *:min-w-0">
			<Button asChild>
				<a
					href={href}
					{...(href.startsWith("https:") && {
						target: "_blank",
						rel: "noreferrer",
					})}
				>
					{link.label}
				</a>
			</Button>
			<p>{link.next}</p>
		</div>
	);
}

export function AgentSetup({
	address,
	agent,
	setAgent,
	hasManualCopy = false,
}: {
	address: string;
	agent: Agent;
	setAgent: (agent: Agent) => void;
	/** Whether a refused copy explains how to copy by hand. */
	hasManualCopy?: boolean;
}) {
	const { name, link, how, text } = agents[agent];
	const label = link?.hasAddress ? `${name} did not open?` : `${name}.`;
	return (
		<>
			<AgentSelector value={agent} onValueChange={setAgent} />
			<AgentLink agent={agent} address={address} />
			<div className="grid gap-2 *:min-w-0">
				<p aria-live="polite">
					<strong className="font-semibold">
						{agent === "claude" ? "Set up manually." : label}
					</strong>{" "}
					{how}
				</p>
				<CodeBlock
					key={agent}
					text={text(address)}
					hasManualCopy={hasManualCopy}
				/>
			</div>
		</>
	);
}
