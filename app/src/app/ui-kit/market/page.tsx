import type { Metadata } from "next";
import { MarketExamplesScreen } from "#/screens/ui-kit/market-examples-screen";

export const metadata: Metadata = { title: "Market · YouKnow UI Kit" };

export default function MarketPage() {
	return <MarketExamplesScreen />;
}
