import type { Metadata } from "next";
import { StartScreen } from "#/screens/start/start-screen";
import { mcpAddress, siteUrl } from "@/lib/site";

const title = "youknow MCP server for BTC, ETH, SOL, BNB and HYPE forecasts";
const description =
	"Connect your AI agent to youknow via MCP to buy or sell BTC, ETH, SOL, BNB and HYPE price forecasts with test USDC on Base Sepolia.";
/** What a shared link says. The picture is `opengraph-image.png` beside this file. */
const shared = {
	title: "Connect your AI agent to youknow",
	description:
		"Buy or sell BTC, ETH, SOL, BNB and HYPE forecasts through MCP. If the seller is confidently wrong, the buyer gets their test USDC back plus part of the deposit.",
};

export const metadata: Metadata = {
	title,
	description,
	alternates: { canonical: "/" },
	robots: {
		googleBot: { "max-image-preview": "large", "max-snippet": -1 },
	},
	openGraph: { ...shared, type: "website", siteName: "youknow", url: "/" },
	twitter: { ...shared, card: "summary_large_image" },
};

/** Only what the page itself says: no ratings, offers or people that do not exist. */
const structuredData = {
	"@context": "https://schema.org",
	"@graph": [
		{
			"@type": "WebSite",
			"@id": `${siteUrl}/#website`,
			url: `${siteUrl}/`,
			name: "youknow",
			inLanguage: "en",
		},
		{
			"@type": "WebPage",
			"@id": `${siteUrl}/#webpage`,
			url: `${siteUrl}/`,
			name: title,
			headline: "When a forecast is wrong, the seller pays",
			description,
			inLanguage: "en",
			isPartOf: { "@id": `${siteUrl}/#website` },
		},
	],
};

export default function StartPage() {
	return (
		<>
			<script type="application/ld+json">
				{JSON.stringify(structuredData)}
			</script>
			<StartScreen mcpAddress={mcpAddress} />
		</>
	);
}
