import { Example } from "./example";
import { UiKitPage } from "./ui-kit-page";
import { DepositPreview, PaymentDemo } from "./wallet-transactions-examples";

export function WalletTransactionsScreen() {
	return (
		<UiKitPage
			title="Wallet transactions"
			description="Simulated wallets and test USDC. No real signatures or transfers."
		>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="01" title="Buy a forecast">
					<PaymentDemo />
				</Example>
				<Example number="02" title="Deposit preview">
					<DepositPreview />
				</Example>
			</div>
		</UiKitPage>
	);
}
