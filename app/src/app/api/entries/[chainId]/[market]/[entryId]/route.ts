import { getApplication } from "#/composition/application";
import { getEntry } from "#/features/rounds/api/get-rounds";

export function GET(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return getEntry(getApplication(), request, params);
}
