import type { Metadata } from "next";
import { DataDisplayScreen } from "#/screens/ui-kit/data-display-screen";

export const metadata: Metadata = { title: "Data display · YouKnow UI Kit" };

export default function DataDisplayPage() {
	return <DataDisplayScreen />;
}
