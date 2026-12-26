import type { Metadata } from "next";
import { MarketScreen } from "#/screens/ui-kit/market-screen";

export const metadata: Metadata = { title: "Market · YouKnow UI Kit" };

export default function MarketPage() {
	return <MarketScreen />;
}
