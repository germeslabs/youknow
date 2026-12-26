import type { Metadata } from "next";
import { NavigationScreen } from "#/screens/ui-kit/navigation-screen";

export const metadata: Metadata = { title: "Navigation · YouKnow UI Kit" };

export default function NavigationPage() {
	return <NavigationScreen />;
}
