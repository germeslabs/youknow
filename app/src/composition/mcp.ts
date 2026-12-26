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
			const { chainId, market } = prepared.order;
			const { kind, state, entryId, txHash, reason } = payment;
			return {
				kind,
				state,
				entry: entryId ? { chainId, market, id: BigInt(entryId) } : null,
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
