import { getApplication } from "#/composition/application";
import { getRound } from "#/features/rounds/api/get-rounds";

export function GET(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return getRound(getApplication(), request, params);
}
