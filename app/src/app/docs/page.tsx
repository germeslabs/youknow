import type { Metadata } from "next";
import { DocsScreen } from "#/screens/docs/docs-screen";
import { mcpAddress } from "@/lib/site";

export const metadata: Metadata = {
	title: "MCP docs · youknow",
	description:
		"Connect an AI agent to the youknow MCP server: the address, the tools, and how to buy and sell a forecast.",
	alternates: { canonical: "/docs" },
};

export default function DocsPage() {
	return <DocsScreen mcpAddress={mcpAddress} />;
}
