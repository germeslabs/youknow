import type { Metadata } from "next";
import { CatalogScreen } from "#/screens/ui-kit/catalog-screen";

export const metadata: Metadata = { title: "Components · YouKnow UI Kit" };

export default function UiKitPage() {
	return <CatalogScreen />;
}
