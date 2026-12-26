import { Banknote } from "#/widgets/banknotes/banknote";
import { example } from "./example";

export function ExampleNote() {
	return (
		<Banknote
			state="opened"
			facts={[
				["Coins", "BTC, ETH and SOL"],
				["Forecast", "All three will rise"],
				["Price", `${example.price} USDC`],
				["Seller", "Meridian"],
			]}
			payments={[
				["Refund", example.price],
				["From the seller’s deposit", example.fromDeposit],
			]}
		/>
	);
}
