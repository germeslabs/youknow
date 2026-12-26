import { isAppError } from "#/core/errors/app-error";
import type { McpMarket } from "#/features/mcp/domain/market";
import type { Application } from "./create-application";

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
		prepareBuy: async ({ chainId, market, id }, buyer) => {
			const { orderId, price, authorization, typedData } =
				await getApplication().prepareOrder(
					{ kind: "buy", chainId, market, entryId: id },
					buyer,
				);
			return {
				orderId,
				price,
				expiresAt: authorization.validBefore,
				typedData,
			};
		},
		submitOrder: async (orderId, signature) => {
			const application = getApplication();
			const accepted = await application.submitOrder(orderId, signature);
			const payment = await application.waitForPayment(accepted);
			const prepared = await application.getPreparedOrder(orderId);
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
							// After a reorganization the entry can be gone. The payment is still the answer.
							if (isAppError(error) && error.kind === "not_found") return null;
							throw error;
						})
				: null;
			const { kind, state, entryId, txHash, reason } = payment;
			return {
				kind,
				state,
				entry: entryId ? { chainId, market, id: BigInt(entryId) } : null,
				opensAt: purchase?.start ?? null,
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
