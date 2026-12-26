import type { Metadata } from "next";
import { LayoutSurfacesScreen } from "#/screens/ui-kit/layout-surfaces-screen";

export const metadata: Metadata = {
	title: "Layout and surfaces · YouKnow UI Kit",
};

export default function LayoutSurfacesPage() {
	return <LayoutSurfacesScreen />;
}
