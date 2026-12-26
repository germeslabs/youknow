import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { describeClaim, sumOf } from "../domain/claim";
import type { McpMarket } from "../domain/market";
import { formatUsdc } from "../domain/money";
import { describeDelay } from "../domain/round";
import {
	addressField,
	cursorField,
	toCursor,
	toHex,
	toPosition,
} from "./fields";
import { registerTool } from "./register-tool";

const output = z.object({
	summary: z.string(),
	warning: z.string().optional(),
	now: z.int().describe("Time of the latest block, in Unix seconds"),
	asOf: z
		.int()
		.nullable()
		.describe("The list is complete up to this time. Null: not read yet"),
	nextCursor: z.string().nullable().describe("For the next page, if any"),
	claims: z.array(
		z.object({
			kind: z
				.enum(["refund", "payout"])
				.describe(
					"refund: for a forecast you bought. payout: for one you sold",
				),
			entry: z.string(),
			state: z
				.enum(["waiting", "ready", "paid"])
				.describe(
					"waiting: for the end of the round, its prices or the reveal of the forecast. ready: it will be paid without a request, and with amount 0 nothing is due. paid: you have it. The amount and txHash can follow later",
				),
			amount: z
				.string()
				.nullable()
				.describe("USDC base units (6 decimals). Null while it is not known"),
			txHash: z.string().nullable(),
			transaction: z
				.object({
					chainId: z.int(),
					to: z.string(),
					data: z.string(),
					value: z.string(),
				})
				.optional()
				.describe(
					"Only if the money does not arrive: call this tool again and, if it is still ready, send it from any wallet that has ETH for gas. The money goes to the wallet you asked about",
				),
		}),
	),
});

export function registerPrepareClaim(
	server: McpServer,
	market: McpMarket,
): void {
	registerTool(server, market.checkRate, {
		name: "prepare_claim",
		title: "See refunds and payouts",
		description:
			"Shows what a wallet has been paid, what is ready and what still waits for a result. The money arrives without a request, usually within minutes. If something stays ready for longer than 10 minutes, call this tool again, so that you do not claim money already paid, and send the transaction from any wallet with ETH for gas.",
		input: z.strictObject({
			address: addressField.describe("The wallet that bought or sold"),
			cursor: cursorField.optional(),
		}),
		output,
		isReadOnly: true,
		run: async ({ address, cursor }) => {
			const page = await market.listClaims(
				toHex(address),
				cursor ? toPosition(cursor) : undefined,
			);
			const waiting = page.items.filter(
				({ claimed, ready }) => !claimed && !ready,
			).length;
			const justPaid = page.items.filter(
				({ claimed, amount }) => claimed && amount === null,
			).length;
			const warning = describeDelay(page);
			const amountsFollow = warning
				? "the amount is missing while the data is old"
				: "the amount follows in a few seconds";
			const more = page.nextCursor ? " There is more with nextCursor." : "";
			return {
				summary: `Here: ${formatUsdc(sumOf(page.items, true))} paid, ${formatUsdc(sumOf(page.items, false))} ready, ${waiting} waiting for a result or a reveal.${justPaid > 0 ? ` ${justPaid} more just paid, ${amountsFollow}.` : ""}${more}${warning ? ` ${warning}` : ""}`,
				...(warning && { warning }),
				now: page.now,
				asOf: page.asOf,
				nextCursor: toCursor(page.nextCursor),
				claims: page.items.map(({ call, ...claim }) =>
					describeClaim(claim, call),
				),
			};
		},
	});
}
