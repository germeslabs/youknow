import { MarketExamples } from "./market-examples";
import { UiKitPage } from "./ui-kit-page";

export function MarketScreen() {
	return (
		<UiKitPage
			title="Market"
			description="Find a forecast, a seller or an old deal. All data is invented."
		>
			<MarketExamples />
		</UiKitPage>
	);
}
