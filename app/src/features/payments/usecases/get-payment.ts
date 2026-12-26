import { notFound } from "#/core/errors/app-error";
import { type Payment, toPayment } from "../domain/payment";
import type { PaymentStore } from "../ports/payment-store";

type Store = { store: Pick<PaymentStore, "get"> };

export async function getPayment(
	{ store }: Store,
	paymentId: string,
): Promise<Payment> {
	const stored = await store.get(paymentId);
	if (!stored) throw notFound("There is no such payment", "payments.not_found");
	return toPayment(stored);
}

const WAIT_MS = 20_000;
const PAUSE_MS = 500;

/** Waits up to 20 seconds for the end of a payment. After that the caller gets it as it is and asks again later. */
export async function waitForPayment(
	{ store, sleep }: Store & { sleep: (ms: number) => Promise<void> },
	payment: Payment,
): Promise<Payment> {
	let latest = payment;
	for (let waited = 0; waited < WAIT_MS; waited += PAUSE_MS) {
		if (latest.state === "done" || latest.state === "failed") return latest;
		if (latest.paymentId === null) return latest;
		await sleep(PAUSE_MS);
		latest = await getPayment({ store }, latest.paymentId);
	}
	return latest;
}
