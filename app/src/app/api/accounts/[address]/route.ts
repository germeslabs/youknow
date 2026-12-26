import { getApplication } from "#/composition/application";
import { getAccount } from "#/features/rounds/api/get-rounds";

export function GET(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return getAccount(getApplication(), request, params);
}
