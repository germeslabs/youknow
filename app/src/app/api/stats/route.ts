import { getApplication } from "#/composition/application";
import { getStats } from "#/features/rounds/api/get-rounds";

// Never prerender: the answer comes from the database of the running server.
export const dynamic = "force-dynamic";

export function GET(request: Request) {
	return getStats(getApplication(), request);
}
