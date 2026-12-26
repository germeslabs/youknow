export type Agent = "code" | "codex" | "cursor" | "claude" | "gpt" | "other";

// Keep a URL with shell metacharacters a single POSIX argument.
const shell = (address: string) =>
	/^[\w.:/~-]+$/.test(address)
		? address
		: `'${address.replaceAll("'", "'\\''")}'`;

/** The agents to choose from, and how each of them gets the address of our server. */
export const agents = {
	code: {
		name: "Claude Code",
		mark: "code",
		tested: true,
		how: "Run this in your terminal",
		text: (address: string) =>
			`claude mcp add --transport http youknow ${shell(address)}`,
	},
	codex: {
		name: "Codex",
		mark: "codex",
		tested: true,
		how: "Run this in your terminal",
		text: (address: string) => `codex mcp add youknow --url ${shell(address)}`,
	},
	cursor: {
		name: "Cursor",
		mark: "cursor",
		tested: false,
		how: "Add this to the file .cursor/mcp.json",
		text: (address: string) =>
			`{ "mcpServers": { "youknow": { "url": ${JSON.stringify(address)} } } }`,
	},
	claude: {
		name: "Claude",
		mark: "claude",
		tested: false,
		how: "Open Settings, then Connectors, add a custom connector and paste this address",
		text: (address: string) => address,
	},
	gpt: {
		name: "ChatGPT",
		mark: "openai",
		tested: false,
		how: "Turn on developer mode in the settings, create a connector and paste this address",
		text: (address: string) => address,
	},
	other: {
		name: "Another agent",
		mark: "mcp",
		tested: false,
		how: "Add this address as a remote MCP server",
		text: (address: string) => address,
	},
} as const satisfies Record<
	Agent,
	{
		name: string;
		mark: string;
		tested: boolean;
		how: string;
		text: (address: string) => string;
	}
>;

export const agentIds = Object.keys(agents) as Agent[];
