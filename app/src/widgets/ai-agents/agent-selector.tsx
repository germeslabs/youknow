"use client";

import { IntegrationLogo } from "#/features/product-display";
import { ChoiceCard, ChoiceGroup } from "@/components/ui/choice-group";
import { type Agent, agentIds, agents } from "./agents";

function AgentSelector({
	value,
	onValueChange,
	added = [],
}: {
	value: Agent;
	onValueChange: (agent: Agent) => void;
	/** Agents whose wallet is already followed here. */
	added?: readonly Agent[];
}) {
	return (
		<ChoiceGroup
			aria-label="Your agent"
			className="grid-cols-3 gap-2 md:gap-2.5 lg:grid-cols-6"
			value={value}
			onValueChange={(next) => onValueChange(next as Agent)}
		>
			{agentIds.map((id) => (
				<ChoiceCard
					key={id}
					value={id}
					className="group/agent min-h-[116px] px-1 md:min-h-[138px]"
					hint={
						added.includes(id)
							? "Added"
							: agents[id].tested
								? "Tested"
								: "Not tested yet"
					}
				>
					<span className="grid justify-items-center gap-2.5 pb-0.5 max-md:text-[15px]">
						<span className="grid size-[42px] place-content-center rounded-full bg-ground group-has-checked/agent:bg-white">
							<IntegrationLogo name={agents[id].mark} label="" />
						</span>
						{agents[id].name}
					</span>
				</ChoiceCard>
			))}
		</ChoiceGroup>
	);
}

export { type Agent, AgentSelector };
