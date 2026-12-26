"use client";

import { type ReactElement, useState } from "react";
import { ChoiceCard, ChoiceGroup } from "@/components/ui/choice-group";
import { CodeBlock } from "@/components/ui/code-block";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { type Agent, agentIds, agents } from "./agents";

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
	const { name, how, text } = agents[agent];
	return (
		<Dialog>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent
				title="Connect your agent"
				className="gap-5 md:w-[540px] md:max-h-[calc(100dvh-32px)]"
			>
				<ChoiceGroup
					aria-label="Your agent"
					className="grid-cols-2 gap-2 sm:grid-cols-3"
					value={agent}
					onValueChange={(next) => setAgent(next as Agent)}
				>
					{agentIds.map((id) => (
						<ChoiceCard
							key={id}
							value={id}
							className="group/agent px-1 py-2.5"
							hint={agents[id].tested ? "Tested" : "Not tested yet"}
						>
							<span className="grid justify-items-center gap-1.5 text-[15px]">
								<span className="grid size-9 place-content-center rounded-full bg-ground group-has-checked/agent:bg-white">
									<span
										className="size-6 bg-contain bg-center bg-no-repeat"
										style={{ backgroundImage: `url(${agents[id].mark})` }}
									/>
								</span>
								{agents[id].name}
							</span>
						</ChoiceCard>
					))}
				</ChoiceGroup>
				<div className="grid gap-2 *:min-w-0">
					<p aria-live="polite">
						<strong className="font-semibold">{name}.</strong> {how}
					</p>
					<CodeBlock key={agent} text={text(address)} />
				</div>
			</DialogContent>
		</Dialog>
	);
}
