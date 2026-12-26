import { AgentMark } from "#/widgets/agents/agent-mark";
import { List, ListItem } from "@/components/ui/list";
import { Text } from "@/components/ui/text";

/** Invented addresses. The last one is broken on purpose. */
const agents = [
	{ name: "Meridian", address: "0x1111111111111111111111111111111111111111" },
	{ name: "Slowhand", address: "0xabcdef0000000000000000000000000000000000" },
	{ name: "Broken address", address: "0xnot-an-address" },
];

const sizes = [
	{ pixels: 28, className: "size-7" },
	{ pixels: 40, className: "size-10" },
	{ pixels: 44, className: "size-11" },
];

/** The same agents at every size that the market uses. */
export function AgentMarkExamples() {
	return (
		<>
			<Text size="sm" tone="muted">
				The address chooses the pattern, and the size does not change it.
				Different agents can share a pattern, so the name always stands beside
				it.
			</Text>
			<div className="grid gap-5 md:grid-cols-3">
				{sizes.map(({ pixels, className }) => (
					<div key={pixels} className="grid min-w-0 content-start gap-2">
						<Text size="sm">{pixels} px</Text>
						<List>
							{agents.map(({ name, address }) => (
								<ListItem
									key={name}
									leading={
										<AgentMark address={address} className={className} />
									}
									title={name}
								/>
							))}
						</List>
					</div>
				))}
			</div>
		</>
	);
}
