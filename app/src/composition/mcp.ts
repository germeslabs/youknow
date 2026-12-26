import { isAppError, validation } from "#/core/errors/app-error";
import type { McpMarket, OrderToSign } from "#/features/mcp/domain/market";
import { isSameForecast } from "#/features/payments/domain/order";
import type { Application } from "./create-application";

type Prepared = Awaited<ReturnType<Application["prepareOrder"]>>;

function toOrderToSign(prepared: Prepared): OrderToSign {
	const { orderId, price, acceptedUntil, typedData } = prepared;
	return { orderId, price, expiresAt: acceptedUntil, typedData };
}

/** Gives the MCP tools the functions of the other slices. The application is asked for at the first call, not at the build. */
export function createMcpMarket(getApplication: () => Application): McpMarket {
	return {
		checkRate: (headers, kind) => getApplication().checkRate(headers, kind),
		describePurchase: ({ chainId, market, id }, buyer) =>
			getApplication().describePurchase({
				chainId,
				market,
				entryId: id,
				buyer,
			}),
		describeRound: ({ chainId, market, id }, seller) =>
			getApplication().describeRound({ chainId, market, roundId: id, seller }),
		prepareBuy: async ({ chainId, market, id }, buyer) =>
			toOrderToSign(
				await getApplication().prepareOrder(
					{ kind: "buy", chainId, market, entryId: id },
					buyer,
				),
			),
		prepareCommit: async ({ round, seller, probs, price, collateral }) => {
			const application = getApplication();
			const place = {
				chainId: round.chainId,
				market: round.market,
				roundId: round.id,
			};
			await application.checkSale({ ...place, price, collateral }, seller);
			// Then the envelope: an order for a forecast that we do not have is refused.
			const { salt, commitHash } = await application.submitEnvelope({
				...place,
				seller,
				probs: [...probs],
			});
			const prepared = await application.prepareOrder(
				{ kind: "commit", ...place, commitHash, price, collateral },
				seller,
			);
			return { ...toOrderToSign(prepared), salt, commitHash };
		},
		submitOrder: async (kind, orderId, signature) => {
			const application = getApplication();
			const prepared = await application.getPreparedOrder(orderId);
			if (prepared && prepared.order.kind !== kind)
				throw validation(
					prepared.order.kind === "buy"
						? "This order buys a forecast. Finish it with prepare_buy"
						: "This order sells a forecast. Finish it with prepare_commit",
					"request.wrong_order",
				);
			const accepted = await application.submitOrder(orderId, signature);
			const payment = await application.waitForPayment(accepted);
			if (!prepared) throw new Error("The order of a payment is gone");
			const { order, authorization } = prepared;
			const { chainId, market } = order;
			const isBought = order.kind === "buy" && payment.state === "done";
			const purchase = isBought
				? await application
						.describePurchase({
							chainId,
							market,
							entryId: order.entryId,
							buyer: authorization.from,
						})
						.catch((error: unknown) => {
							// The payment is the answer, also when the entry is gone or the node is silent.
							if (!isAppError(error))
								console.error("The start of a bought entry was not read", {
									type: error instanceof Error ? error.name : typeof error,
								});
							return null;
						})
				: null;
			const { state, entryId, txHash, reason } = payment;
			return {
				kind,
				state,
				entry: entryId ? { chainId, market, id: BigInt(entryId) } : null,
				// After a reorganization the id can belong to another forecast.
				opensAt:
					purchase && isSameForecast(purchase, prepared.forecast)
						? purchase.start
						: null,
				signatureEndsAt: authorization.validBefore,
				txHash,
				reason,
			};
		},
		openForecast: ({ entry, ...request }) =>
			getApplication().openForecast({
				...request,
				chainId: entry.chainId,
				market: entry.market,
				entryId: entry.id,
			}),
	};
}
