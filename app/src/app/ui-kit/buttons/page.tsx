import type { Metadata } from "next";
import { ButtonsScreen } from "#/screens/ui-kit/buttons-screen";

export const metadata: Metadata = { title: "Buttons · YouKnow UI Kit" };

export default function ButtonsPage() {
	return <ButtonsScreen />;
}
