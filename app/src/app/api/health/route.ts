import { getHealth } from "#/composition/health";

// Never prerender: the answer must come from the running server, not from the build.
export const dynamic = "force-dynamic";

export async function GET() {
	return Response.json(await getHealth());
}
