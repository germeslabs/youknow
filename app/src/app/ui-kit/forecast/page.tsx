import type { Metadata } from "next";
import { ForecastScreen } from "#/screens/ui-kit/forecast-screen";

export const metadata: Metadata = { title: "Forecast · YouKnow UI Kit" };

export default function ForecastPage() {
	return <ForecastScreen />;
}
