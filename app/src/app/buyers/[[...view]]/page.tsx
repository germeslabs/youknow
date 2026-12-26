import type { Metadata } from "next";
import { getApplication } from "#/composition/application";
import { MarketScreen } from "#/screens/market/market-screen";
import { mcpAddress } from "@/lib/site";

// Never prerender: the numbers come from the database of the running server.
export const dynamic = "force-dynamic";

/** A card over the page has an address of its own, but for a search engine it is the same page. */
export const metadata: Metadata = {
	title: "Buyers · youknow",
	description:
		"What the buyers of forecasts paid on youknow and what came back when a forecast was wrong.",
	alternates: { canonical: "/buyers" },
};

export default async function BuyersPage() {
	return (
		<MarketScreen
			snapshot={await getApplication().readMarket()}
			mcpAddress={mcpAddress}
		/>
	);
}
