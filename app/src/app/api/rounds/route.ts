import { getApplication } from "#/composition/application";
import { getRounds } from "#/features/rounds/api/get-rounds";

// Never prerender: the answer comes from the database of the running server.
export const dynamic = "force-dynamic";

export function GET(request: Request) {
	return getRounds(getApplication(), request);
}
