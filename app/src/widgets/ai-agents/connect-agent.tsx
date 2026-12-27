"use client";

import { type ReactElement, useState } from "react";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { AgentSelector } from "./agent-selector";
import { type Agent, agents } from "./agents";

/**
 * The main action of the site: a window that connects an agent, with a link that opens it and a text to copy when the link
 * does not work. The site never learns whose agent it is, so the window asks for nothing.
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
	const { name, link, how, text } = agents[agent];
	return (
		<>
			<AgentSelector value={agent} onValueChange={setAgent} />
			{link ? (
				<div className="grid gap-2 *:min-w-0">
					<Button asChild>
						{/* A web page opens in a new tab. The address of an app leaves this page where it is. */}
						<a
							href={link.href(address)}
							{...(link.href(address).startsWith("https:") && {
								target: "_blank",
								rel: "noreferrer",
							})}
						>
							{link.label}
						</a>
					</Button>
					<p>{link.next}</p>
				</div>
			) : null}
			<div className="grid gap-2 *:min-w-0">
				<p aria-live="polite">
					<strong className="font-semibold">
						{link?.hasAddress ? `${name} did not open?` : `${name}.`}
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
