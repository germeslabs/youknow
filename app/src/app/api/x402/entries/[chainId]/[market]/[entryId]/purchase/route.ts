import { getApplication } from "#/composition/application";
import { payForCopy } from "#/features/payments/api/pay-order";

export function POST(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return payForCopy(getApplication(), request, params);
}
