"use client";

import { IntegrationLogo } from "#/features/product-display";
import { ChoiceCard, ChoiceGroup } from "@/components/ui/choice-group";
import { type Agent, agentIds, agents } from "./agents";

function AgentSelector({
	value,
	onValueChange,
}: {
	value: Agent;
	onValueChange: (agent: Agent) => void;
}) {
	return (
		<ChoiceGroup
			aria-label="Your agent"
			className="grid-cols-3 gap-2"
			value={value}
			onValueChange={(next) => onValueChange(next as Agent)}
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
