import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Starts the real Codex and Claude Code of the folder `CLIENTS`, as their users do, but with our stand-in for the model. */
type Program = { command: string; args: string[] };
export type AgentClient = {
  name: "Codex" | "Claude Code";
  version: string;
  /** In words for the evidence: what the client may do without asking. */
  permissionMode: string;
  /** Files where the client keeps its settings, relative to the home folder. */
  settings: string;
  add: (launch: readonly string[]) => Promise<string>;
  list: () => Promise<string>;
  remove: () => Promise<string>;
  session: (model: string, how?: How) => Promise<string>;
};
type How = {
  /** The client begins without a server that starts slowly, as it does for its users. */
  asUsual?: boolean;
  /** The user has allowed a purchase before, so the client passes it on without a question. */
  purchaseAllowed?: boolean;
};

const prompt = "Use the youknow tools.";

function runner({ command, args }: Program, cwd: string, env: Record<string, string>) {
  return (more: readonly string[], extra: Record<string, string> = {}) =>
    new Promise<string>((resolve, reject) => {
      const child = spawn(command, [...args, ...more], {
        cwd,
        env: { ...env, ...extra },
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 90_000,
      });
      let output = "";
      for (const stream of [child.stdout, child.stderr])
        stream.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
      child.once("error", reject);
      child.once("close", (code) => {
        if (code === 0) resolve(output);
        else reject(new Error(`${command} ${more[0]} ended with ${code}:\n${output}`));
      });
    });
}

function find(folder: string, name: string, program: string) {
  const root = join(folder, "node_modules", name);
  const file = join(root, program);
  if (!existsSync(file)) throw new Error(`CLIENTS has no ${name}`);
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    version: string;
  };
  return { file, version };
}

export function agentClients(
  folder: string,
  work: string,
  env: Record<string, string>,
): AgentClient[] {
  const codex = find(folder, "@openai/codex", "bin/codex.js");
  const runCodex = runner({ command: process.execPath, args: [codex.file] }, work, env);
  // The same name on every system.
  const claude = find(folder, "@anthropic-ai/claude-code", "bin/claude.exe");
  const runClaude = runner({ command: claude.file, args: [] }, work, env);
  return [
    {
      name: "Codex",
      version: codex.version,
      permissionMode: "codex exec, defaults",
      settings: ".codex/config.toml",
      add: (launch) => runCodex(["mcp", "add", "youknow", "--", ...launch]),
      list: () => runCodex(["mcp", "list"]),
      remove: () => runCodex(["mcp", "remove", "youknow"]),
      session: (model, { asUsual = false, purchaseAllowed = false } = {}) =>
        runCodex([
          "exec",
          // The stand-in for the model cannot wait for tools that come later, a person can.
          ...(asUsual ? [] : ["--config", "mcp_optional_startup_grace_ms=30000"]),
          ...(purchaseAllowed
            ? ["--config", 'mcp_servers.youknow.tools.buy_forecast.approval_mode="approve"']
            : []),
          "--skip-git-repo-check",
          "--json",
          "--config",
          `model_providers.acceptance={name="acceptance",base_url="${model}/v1",wire_api="responses"}`,
          "--config",
          'model_provider="acceptance"',
          "--config",
          // A name that Codex knows, so that it offers and shortens as for this model. No request leaves the computer.
          'model="gpt-5.5"',
          prompt,
        ]),
    },
    {
      name: "Claude Code",
      version: claude.version,
      permissionMode: "claude -p, defaults, the youknow tools allowed",
      settings: ".claude.json",
      add: ([command, ...args]) => {
        // As the app writes it, W17: with `alwaysLoad` a session waits up to 5 seconds for the server.
        const entry = JSON.stringify({ type: "stdio", command, args, alwaysLoad: true });
        return runClaude(["mcp", "add-json", "--scope", "user", "youknow", entry]);
      },
      list: () => runClaude(["mcp", "get", "youknow"]).catch(String),
      remove: () => runClaude(["mcp", "remove", "--scope", "user", "youknow"]),
      session: (model) =>
        runClaude(["-p", prompt, "--allowedTools", "mcp__youknow", "--output-format", "json"], {
          ANTHROPIC_BASE_URL: model,
          ANTHROPIC_API_KEY: "acceptance",
        }),
    },
  ];
}
