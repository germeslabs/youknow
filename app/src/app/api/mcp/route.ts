import { getApplication } from "#/composition/application";
import { createMcpMarket } from "#/composition/mcp";
import { createMcpEndpoint } from "#/features/mcp/api/endpoint";

export const dynamic = "force-dynamic";

const handler = createMcpEndpoint(createMcpMarket(getApplication));

export { handler as DELETE, handler as GET, handler as POST };
