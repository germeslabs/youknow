import { getApplication } from "#/composition/application";
import { readPayment } from "#/features/payments/api/get-payment";

export function GET(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return readPayment(getApplication(), request, params);
}
