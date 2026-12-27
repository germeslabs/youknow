import claude from "./marks/claude.svg";
import code from "./marks/code.svg";
import codex from "./marks/codex.svg";
import cursor from "./marks/cursor.svg";
import gemini from "./marks/gemini.svg";
import mcp from "./marks/mcp.svg";
import openai from "./marks/openai.svg";
import vscode from "./marks/vscode.svg";

export type Agent =
	| "code"
	| "codex"
	| "cursor"
	| "vscode"
	| "claude"
	| "gpt"
	| "gemini"
	| "other";

// Keep a URL with shell metacharacters a single POSIX argument.
const shell = (address: string) =>
	/^[\w.:/~-]+$/.test(address)
		? address
		: `'${address.replaceAll("'", "'\\''")}'`;

const query = (values: Record<string, string>) =>
	Object.entries(values)
		.map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
		.join("&");

/** Opens the agent. The person confirms there: no link adds a server by itself. */
type Link = {
	label: string;
	href: (address: string) => string;
	/** What the person does after the click. */
	next: string;
	/** Whether the link carries our address. Without it the text below is the next step, not a way around the link. */
	hasAddress: boolean;
};

type Way = {
	name: string;
	mark: string;
	/** Whether we have used our MCP server with this agent. */
	tested: boolean;
	/** Left out when the agent has no link for this. */
	link?: Link;
	/** Where the text goes. */
	how: string;
	/** What to copy. */
	text: (address: string) => string;
};

/**
 * The agents to choose from, and how each of them gets the address of our MCP server: docs/specs/mcp.md. The marks belong
 * to their owners. The one of VS Code is a plain sign for an editor, not its logo.
 */
export const agents: Record<Agent, Way> = {
	code: {
		name: "Claude Code",
		mark: code.src,
		tested: true,
		link: {
			label: "Open in Claude Code",
			// The new session starts in the home folder, so the server is added for every folder.
			href: (address) =>
				`claude-cli://open?${query({ q: `Run this command to add the youknow MCP server, then tell me to start a new session:\nclaude mcp add --scope user --transport http youknow ${shell(address)}` })}`,
			next: "Claude Code opens on your computer with the request written. Send it and allow the command.",
			hasAddress: true,
		},
		how: "Run this in the terminal on your computer",
		text: (address) =>
			`claude mcp add --transport http youknow ${shell(address)}`,
	},
	codex: {
		name: "Codex",
		mark: codex.src,
		tested: true,
		link: {
			label: "Open in Codex",
			href: (address) =>
				`codex://new?${query({ prompt: `Run this command to add the youknow MCP server, then tell me to start a new chat:\ncodex mcp add youknow --url ${shell(address)}` })}`,
			next: "The desktop app opens with the request written. Send it and allow the command.",
			hasAddress: true,
		},
		how: "Run this in the terminal on your computer",
		text: (address) => `codex mcp add youknow --url ${shell(address)}`,
	},
	cursor: {
		name: "Cursor",
		mark: cursor.src,
		tested: false,
		link: {
			label: "Add to Cursor",
			href: (address) =>
				`cursor://anysphere.cursor-deeplink/mcp/install?${query({ name: "youknow", config: btoa(JSON.stringify({ url: address })) })}`,
			next: "Cursor opens on your computer and asks you to confirm.",
			hasAddress: true,
		},
		how: "On your computer, add this to the file .cursor/mcp.json",
		text: (address) =>
			`{ "mcpServers": { "youknow": { "url": ${JSON.stringify(address)} } } }`,
	},
	vscode: {
		name: "VS Code",
		mark: vscode.src,
		tested: false,
		link: {
			label: "Add to VS Code",
			href: (address) =>
				`vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "youknow", type: "http", url: address }))}`,
			next: "VS Code opens on your computer and shows the server. Select Install there.",
			hasAddress: true,
		},
		how: "On your computer, add this to the file .vscode/mcp.json",
		text: (address) =>
			`{ "servers": { "youknow": { "type": "http", "url": ${JSON.stringify(address)} } } }`,
	},
	claude: {
		name: "Claude",
		mark: claude.src,
		tested: false,
		link: {
			label: "Add to Claude",
			href: (address) =>
				`https://claude.ai/customize/connectors?${query({ modal: "add-custom-connector", connectorName: "youknow", connectorUrl: address })}`,
			next: "Claude opens with the name and the address filled in. Check them and confirm.",
			hasAddress: true,
		},
		how: "Open Settings, then Connectors, add a custom connector and paste this address",
		text: (address) => address,
	},
	gpt: {
		name: "ChatGPT",
		mark: openai.src,
		tested: false,
		link: {
			label: "Open ChatGPT",
			href: () => "https://chatgpt.com/plugins",
			next: "ChatGPT can’t take the address from a link, so copy it first.",
			hasAddress: false,
		},
		how: "In Plugins, select the plus button, then Add custom MCP server, and paste this address",
		text: (address) => address,
	},
	gemini: {
		name: "Gemini CLI",
		mark: gemini.src,
		tested: false,
		how: "Run this in the terminal on your computer",
		text: (address) =>
			`gemini mcp add --scope user --transport http youknow ${shell(address)}`,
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
