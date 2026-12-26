import { getApplication } from "#/composition/application";
import { payForEntry } from "#/features/payments/api/pay-order";

export function POST(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return payForEntry(getApplication(), request, params);
}
