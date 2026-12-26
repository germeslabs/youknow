import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpMarket } from "../domain/market";
import { describeMarketRules } from "../domain/rules";
import { registerTool } from "./register-tool";

const output = z.object({
	summary: z.string(),
	round: z.array(z.string()),
	seller: z.array(z.string()),
	buyer: z.array(z.string()),
	trust: z.array(z.string()),
	scores: z
		.array(
			z.object({
				stated: z.string(),
				cameTrue: z.string(),
				didNot: z.string(),
			}),
		)
		.describe("Score of one asset as a share of the price"),
	example: z.string(),
	limits: z.object({
		minProbability: z.number().int().describe("Basis points"),
		maxProbability: z.number().int().describe("Basis points"),
		collateralPerCopy: z.string(),
		unrevealedScore: z.string(),
	}),
});

export function registerGetRules(server: McpServer, market: McpMarket): void {
	registerTool(server, market.checkRate, {
		name: "get_rules",
		title: "Rules of the market",
		description:
			"Explains how youknow rounds, scores, payments and risks work. Call it once before you buy or sell a forecast, and tell your user what they can lose.",
		input: z.strictObject({}),
		output,
		isReadOnly: true,
		run: describeMarketRules,
	});
}
