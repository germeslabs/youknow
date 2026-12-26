import type { Metadata } from "next";
import { BanknotesScreen } from "#/screens/ui-kit/banknotes-screen";

export const metadata: Metadata = { title: "Banknotes · YouKnow UI Kit" };

export default function BanknotesPage() {
	return <BanknotesScreen />;
}
