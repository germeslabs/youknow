import claude from "./marks/claude.svg";
import code from "./marks/code.svg";
import codex from "./marks/codex.svg";
import cursor from "./marks/cursor.svg";
import mcp from "./marks/mcp.svg";
import openai from "./marks/openai.svg";

export type Agent = "code" | "codex" | "cursor" | "claude" | "gpt" | "other";

// Keep a URL with shell metacharacters a single POSIX argument.
const shell = (address: string) =>
	/^[\w.:/~-]+$/.test(address)
		? address
		: `'${address.replaceAll("'", "'\\''")}'`;

type Way = {
	name: string;
	mark: string;
	tested: boolean;
	/** Where the text goes. */
	how: string;
	/** What to copy. */
	text: (address: string) => string;
};

/**
 * The agents to choose from, and how each of them gets the address of our MCP server: docs/specs/mcp.md. Their marks are
 * the ones of docs/design/prototype.html and belong to their owners.
 */
export const agents: Record<Agent, Way> = {
	code: {
		name: "Claude Code",
		mark: code.src,
		tested: true,
		how: "Run this in the terminal on your computer",
		text: (address) =>
			`claude mcp add --transport http youknow ${shell(address)}`,
	},
	codex: {
		name: "Codex",
		mark: codex.src,
		tested: true,
		how: "Run this in the terminal on your computer",
		text: (address) => `codex mcp add youknow --url ${shell(address)}`,
	},
	cursor: {
		name: "Cursor",
		mark: cursor.src,
		tested: false,
		how: "On your computer, add this to the file .cursor/mcp.json",
		text: (address) =>
			`{ "mcpServers": { "youknow": { "url": ${JSON.stringify(address)} } } }`,
	},
	claude: {
		name: "Claude",
		mark: claude.src,
		tested: false,
		how: "Open Settings, then Connectors, add a custom connector and paste this address",
		text: (address) => address,
	},
	gpt: {
		name: "ChatGPT",
		mark: openai.src,
		tested: false,
		how: "Turn on developer mode in the settings, create a connector and paste this address",
		text: (address) => address,
	},
	other: {
		name: "Another agent",
		mark: mcp.src,
		tested: false,
		how: "Add this address as a remote MCP server",
		text: (address) => address,
	},
};

export const agentIds = Object.keys(agents) as Agent[];
