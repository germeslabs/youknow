import { type Deployments, findDeployment } from "@youknow/shared";
import type { IClock } from "#/core/ports/clock";
import type { GenerateIdFn } from "#/core/ports/id-generator";
import { createSqliteEnvelopeStore } from "#/features/envelopes/adapters/sqlite-envelope-store";
import { createViemMarketReader } from "#/features/envelopes/adapters/viem-market-reader";
import type {
	OpenRequest,
	PurchaseRequest,
} from "#/features/envelopes/domain/envelope";
import { createPendingEnvelopes } from "#/features/envelopes/domain/pending-envelopes";
import { describePurchase } from "#/features/envelopes/usecases/describe-purchase";
import { describeRound } from "#/features/envelopes/usecases/describe-round";
import { openForecast } from "#/features/envelopes/usecases/open-forecast";
import {
	type SubmitEnvelopeInput,
	submitEnvelope,
} from "#/features/envelopes/usecases/submit-envelope";
import { createSqliteOrderStore } from "#/features/payments/adapters/sqlite-order-store";
import { createSqlitePaymentStore } from "#/features/payments/adapters/sqlite-payment-store";
import { createWorkerStatus } from "#/features/payments/adapters/sqlite-worker-status";
import { createViemMarketReader as createPaymentReader } from "#/features/payments/adapters/viem-market-reader";
import type { Authorization, Order } from "#/features/payments/domain/order";
import type { Payment } from "#/features/payments/domain/payment";
import { acceptPayment } from "#/features/payments/usecases/accept-payment";
import {
	getPayment,
	waitForPayment,
} from "#/features/payments/usecases/get-payment";
import {
	checkSale,
	prepareOrder,
	submitOrder,
} from "#/features/payments/usecases/prepare-order";
import { quoteOrder } from "#/features/payments/usecases/quote-order";
import { createBinancePrices } from "#/features/prices/adapters/binance";
import { createPriceReader } from "#/features/prices/usecases/read-round-prices";
import { createBlockTime } from "#/features/rounds/adapters/block-time";
import { createSqliteClaimStore } from "#/features/rounds/adapters/sqlite-claim-store";
import { createSqliteHistoryStore } from "#/features/rounds/adapters/sqlite-history-store";
import { createSqliteRoundStore } from "#/features/rounds/adapters/sqlite-round-store";
import { createClaimableReader } from "#/features/rounds/adapters/viem-claimable";
import type { Position } from "#/features/rounds/domain/round";
import { listClaims } from "#/features/rounds/usecases/list-claims";
import {
	createStatsReader,
	listTrades,
	readAccount,
} from "#/features/rounds/usecases/read-history";
import { createMarketReader } from "#/features/rounds/usecases/read-market";
import {
	completeUpTo,
	listRounds,
	readEntry,
	readRound,
} from "#/features/rounds/usecases/read-rounds";
import type { ChainClient } from "#/platform/chain/client";
import { createNodeCheck } from "#/platform/chain/node-check";
import { createRateLimit } from "#/platform/http/rate-limit";
import type { SqliteDatabase } from "#/platform/sqlite/client";

export type ApplicationDeps = {
	db: SqliteDatabase;
	chain: ChainClient;
	deployments: Deployments;
	generateSalt: () => `0x${string}`;
	generateId: GenerateIdFn;
	clock: IClock;
	sleep: (ms: number) => Promise<void>;
};

/** Everything the pages, the API and MCP may do. They call these functions directly, never over HTTP. */
export function createApplication(deps: ApplicationDeps) {
	const { db, chain, deployments, generateSalt, generateId, clock, sleep } =
		deps;
	const findMarket = (chainId: number, market: string) =>
		findDeployment(deployments, chainId, market);
	const checkNodeKnows = createNodeCheck(db);
	const envelopes = {
		findMarket,
		reader: createViemMarketReader(chain),
		checkNodeKnows,
		store: createSqliteEnvelopeStore(db),
		pending: createPendingEnvelopes(),
		generateSalt,
		clock,
		logError: (message: string) => console.error(message),
	};
	const payments = {
		findMarket,
		reader: createPaymentReader(chain),
		checkNodeKnows,
		hasEnvelope: envelopes.store.hasForEntry,
		canSendPayments: createWorkerStatus(db, clock).canSendPayments,
		store: createSqlitePaymentStore(db),
		orders: createSqliteOrderStore(db),
		// 32 random bytes, the same as a salt.
		generateNonce: generateSalt,
		generateId,
		clock,
		sleep,
	};
	const rounds = {
		markets: deployments.all,
		store: createSqliteRoundStore(db),
		history: createSqliteHistoryStore(db),
		claims: createSqliteClaimStore(db),
		loadClaimable: createClaimableReader(chain, findMarket),
		loadNow: createBlockTime(chain, clock),
		hasEnvelope: envelopes.store.hasForEntry,
	};
	return {
		/** Call it first in every route and MCP tool, except the health check. */
		checkRate: createRateLimit(clock),
		findMarket,
		/** Time of the latest block, in seconds since 1970. */
		loadNow: rounds.loadNow,
		/** Up to which time the data of a market is complete. */
		loadAsOf: (market: Parameters<typeof completeUpTo>[1][number]) =>
			completeUpTo(rounds.store, [market]),
		canSendPayments: payments.canSendPayments,
		listRounds: (filter: Parameters<typeof listRounds>[1]) =>
			listRounds(rounds, filter),
		readRound: (id: Parameters<typeof readRound>[1], cursor?: Position) =>
			readRound(rounds, id, cursor),
		readEntry: (id: Parameters<typeof readEntry>[1]) => readEntry(rounds, id),
		/** Sales, purchases and payouts of one round. */
		listTrades: (id: Parameters<typeof listTrades>[1], cursor?: Position) =>
			listTrades(rounds, id, cursor),
		/** What an account sold and bought, with totals. */
		readAccount: (address: `0x${string}`, cursor?: Position) =>
			readAccount(rounds, address, cursor),
		/** Numbers of all markets together. */
		readStats: createStatsReader(rounds, clock),
		/** The rounds, forecasts and purchases that the pages of the site show. */
		readMarket: createMarketReader(rounds, clock),
		/** The prices of the coins during a round, for the chart of the first screen. */
		readRoundPrices: createPriceReader({
			loadRound: async (id) => {
				const { assets, start, end } = await readRound(rounds, id);
				const symbols = assets.flatMap(({ symbol }) => symbol ?? []);
				return { symbols, start, end };
			},
			loadPrices: createBinancePrices(),
			clock,
		}),
		/** Refunds and payouts of an account. */
		listClaims: (account: `0x${string}`, cursor?: Position) =>
			listClaims(rounds, account, cursor),
		submitEnvelope: (input: SubmitEnvelopeInput, network = "direct") =>
			submitEnvelope(envelopes, input, network),
		describeRound: (request: Parameters<typeof describeRound>[1]) =>
			describeRound(envelopes, request),
		describePurchase: (request: PurchaseRequest) =>
			describePurchase(envelopes, request),
		openForecast: (request: OpenRequest) => openForecast(envelopes, request),
		quoteOrder: (order: Order) => quoteOrder(payments, order),
		acceptPayment: (order: Order, authorization: Authorization) =>
			acceptPayment(payments, order, authorization),
		/** For MCP: the agent signs the order and sends back only its id and the signature. */
		prepareOrder: (order: Order, wallet: `0x${string}`) =>
			prepareOrder(payments, order, wallet),
		/** Before `submitEnvelope`: refuses a sale that could not be paid for. */
		checkSale: (
			order: Parameters<typeof checkSale>[1],
			wallet: `0x${string}`,
		) => checkSale(payments, order, wallet),
		submitOrder: (orderId: string, signature: `0x${string}`) =>
			submitOrder(payments, orderId, signature),
		/** The order without its signature, to know which market and round a payment is for. */
		getPreparedOrder: (orderId: string) => payments.orders.get(orderId),
		getPayment: (paymentId: string) => getPayment(payments, paymentId),
		waitForPayment: (payment: Payment) => waitForPayment(payments, payment),
	};
}

export type Application = ReturnType<typeof createApplication>;
