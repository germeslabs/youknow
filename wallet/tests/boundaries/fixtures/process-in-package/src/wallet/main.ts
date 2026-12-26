import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

export const start = () => new StdioClientTransport({ command: "sh" }).start();
