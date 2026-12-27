import type { Metadata } from "next";
import { McpGuide } from "#/screens/start/mcp-guide";
import { mcpAddress } from "@/lib/site";

export const metadata: Metadata = {
	title: "MCP docs | youknow",
	description:
		"Connect an agent to youknow, check live rounds without a wallet and learn how to buy or sell forecasts with test USDC.",
	alternates: { canonical: "/docs/mcp" },
};

export default function McpDocsPage() {
	return <McpGuide address={mcpAddress} />;
}
