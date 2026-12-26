// Stands in for the local server: it answers the three public reads with a made-up round.
import { createInterface } from "node:readline";

const tools = ["get_rules", "list_rounds", "get_round"].map((name) => ({
  name,
  description: `Test answer of ${name}`,
  inputSchema: { type: "object", properties: {} },
}));

function answer({ method, params }) {
  if (method === "initialize") {
    return {
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "youknow", version: "0.0.0" },
    };
  }
  if (method === "tools/list") return { tools };
  if (method === "tools/call")
    return { content: [{ type: "text", text: JSON.stringify({ rounds: ["test/1"] }) }] };
  return {};
}

for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.id === undefined) continue;
  process.stdout.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: answer(message) })}\n`,
  );
}
