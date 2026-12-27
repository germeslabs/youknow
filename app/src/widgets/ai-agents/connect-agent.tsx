"use client";

import Link from "next/link";
import { type ReactElement, useState } from "react";
import { CodeBlock } from "@/components/ui/code-block";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { AgentSelector } from "./agent-selector";
import { type Agent, agents } from "./agents";

export function McpDocsLink() {
	return (
		<Link
			href="/docs/mcp"
			target="_blank"
			rel="noopener noreferrer"
			className="w-fit text-sm text-brand-blue underline underline-offset-4"
		>
			MCP docs<span className="sr-only"> (opens in a new tab)</span>
		</Link>
	);
}

/**
 * The main action of the site: a window with the command that connects an agent. The site never learns whose agent it
 * is, so the window asks for nothing.
 */
export function ConnectAgent({
	address,
	children,
}: {
	/** The address of our MCP server. */
	address: string;
	/** The button that opens the window. */
	children: ReactElement;
}) {
	const [agent, setAgent] = useState<Agent>("code");
	return (
		<Dialog>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent title="Connect your agent" size="wide">
				<AgentSetup address={address} agent={agent} setAgent={setAgent} />
			</DialogContent>
		</Dialog>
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
	const { name, how, text } = agents[agent];
	return (
		<>
			<AgentSelector value={agent} onValueChange={setAgent} />
			<div className="grid gap-2 *:min-w-0">
				<p aria-live="polite">
					<strong className="font-semibold">{name}.</strong> {how}
				</p>
				<CodeBlock
					key={agent}
					text={text(address)}
					hasManualCopy={hasManualCopy}
				/>
				<McpDocsLink />
			</div>
		</>
	);
}
