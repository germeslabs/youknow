import { getApplication } from "#/composition/application";
import { getTrades } from "#/features/rounds/api/get-rounds";

export function GET(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return getTrades(getApplication(), request, params);
}
