"use client";

import { ChoiceCard, ChoiceGroup } from "@/components/ui/choice-group";
import { type Agent, agentIds, agents } from "./agents";

export function AgentSelector({
	value,
	onValueChange,
}: {
	value: Agent;
	onValueChange: (agent: Agent) => void;
}) {
	return (
		<ChoiceGroup
			aria-label="Your agent"
			// As many columns as fit "Not tested yet" in one line: two on a phone, three in the panel, four in the window.
			className="grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2"
			value={value}
			onValueChange={(next) => onValueChange(next as Agent)}
		>
			{agentIds.map((id) => (
				<ChoiceCard
					key={id}
					value={id}
					hint={agents[id].tested ? "Tested" : "Not tested yet"}
					icon={
						<span
							className="size-6 bg-contain bg-center bg-no-repeat"
							style={{ backgroundImage: `url(${agents[id].mark})` }}
						/>
					}
				>
					{agents[id].name}
				</ChoiceCard>
			))}
		</ChoiceGroup>
	);
}
