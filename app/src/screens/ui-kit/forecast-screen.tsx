import { ForecastExamples } from "./forecast-examples";
import { UiKitPage } from "./ui-kit-page";

export function ForecastScreen() {
	return (
		<UiKitPage
			title="Forecast"
			description="Buy, sell and see how a deal ends. Invented data, nothing is signed or sent."
		>
			<ForecastExamples />
		</UiKitPage>
	);
}
