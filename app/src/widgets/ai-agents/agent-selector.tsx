"use client";

import type { ReactNode } from "react";
import { ChoiceCard, ChoiceGroup } from "@/components/ui/choice-group";

const names = { claude: "Claude Code", codex: "Codex" };
type Agent = keyof typeof names;

function AgentOption({ agent, logo }: { agent: Agent; logo?: ReactNode }) {
	return (
		<ChoiceCard value={agent} className="min-h-[92px]">
			<span className="grid justify-items-center gap-2">
				{logo && <span aria-hidden="true">{logo}</span>}
				{names[agent]}
			</span>
		</ChoiceCard>
	);
}

function AgentSelector({
	value,
	onValueChange,
	logos,
}: {
	value: Agent;
	onValueChange: (agent: Agent) => void;
	logos?: Partial<Record<Agent, ReactNode>>;
}) {
	return (
		<ChoiceGroup
			aria-label="Your agent"
			className="grid-cols-2"
			value={value}
			onValueChange={(next) => {
				if (next === "claude" || next === "codex") onValueChange(next);
			}}
		>
			<AgentOption agent="claude" logo={logos?.claude} />
			<AgentOption agent="codex" logo={logos?.codex} />
		</ChoiceGroup>
	);
}

export { type Agent, AgentOption, AgentSelector };
