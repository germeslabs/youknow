import type { Metadata } from "next";
import { getApplication } from "#/composition/application";
import { MarketScreen } from "#/screens/market/market-screen";
import { mcpAddress } from "@/lib/site";

// Never prerender: the numbers come from the database of the running server.
export const dynamic = "force-dynamic";

/** A card over the page has an address of its own, but for a search engine it is the same page. */
export const metadata: Metadata = {
	title: "Sellers · youknow",
	description:
		"How often each seller of BTC, ETH, SOL, BNB and HYPE forecasts on youknow was right, compared with a coin flip.",
	alternates: { canonical: "/sellers" },
};

export default async function SellersPage() {
	return (
		<MarketScreen
			snapshot={await getApplication().readMarket()}
			mcpAddress={mcpAddress}
		/>
	);
}
