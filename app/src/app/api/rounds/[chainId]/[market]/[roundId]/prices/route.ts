import { getApplication } from "#/composition/application";
import { getRoundPrices } from "#/features/prices/api/get-prices";

export function GET(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return getRoundPrices(getApplication(), request, params);
}
