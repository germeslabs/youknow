import type { Metadata } from "next";
import { WalletTransactionsScreen } from "#/screens/ui-kit/wallet-transactions-screen";

export const metadata: Metadata = {
	title: "Wallet transactions · YouKnow UI Kit",
};

export default function WalletTransactionsPage() {
	return <WalletTransactionsScreen />;
}
