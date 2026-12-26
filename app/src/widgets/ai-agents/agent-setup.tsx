"use client";

import { type ComponentProps, useState } from "react";
import { Code } from "@/components/ui/code";
import { CodeBlock } from "@/components/ui/code-block";
import { CopyButton } from "@/components/ui/copy-button";
import { Heading } from "@/components/ui/heading";
import { type Agent, AgentSelector } from "./agent-selector";

function AgentSetup({
	address,
	logos,
}: {
	address: string;
	logos?: ComponentProps<typeof AgentSelector>["logos"];
}) {
	const [agent, setAgent] = useState<Agent>("claude");
	const command =
		agent === "claude"
			? "claude mcp add --transport http youknow"
			: "codex mcp add youknow --url";
	// Keep a URL with shell metacharacters a single POSIX argument.
	const argument = /^[\w.:/~-]+$/.test(address)
		? address
		: `'${address.replaceAll("'", "'\\''")}'`;
	const text = `${command} ${argument}`;
	return (
		<div className="grid min-w-0 gap-6">
			<AgentSelector value={agent} onValueChange={setAgent} logos={logos} />
			<div className="grid min-w-0 gap-4">
				<Heading level={3}>Run this in your terminal</Heading>
				<Code
					aria-live="polite"
					className="rounded-lg border border-line bg-ground p-3"
				>
					{text}
				</Code>
				<CopyButton text={text} variant="primary" size="default">
					Copy command
				</CopyButton>
			</div>
			<div className="grid min-w-0 gap-2">
				<Heading level={3}>Add the server by hand</Heading>
				<p className="text-ink-soft">
					In your agent’s MCP settings, add an HTTP server named youknow and
					paste this address.
				</p>
				<CodeBlock text={address} copyLabel="Copy address" />
			</div>
		</div>
	);
}

export { AgentSetup };
