import { createMcpEndpoint } from "#/features/mcp/api/endpoint";

export const dynamic = "force-dynamic";

const handler = createMcpEndpoint();

export { handler as DELETE, handler as GET, handler as POST };
