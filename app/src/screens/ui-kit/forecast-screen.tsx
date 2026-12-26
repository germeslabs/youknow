import { ForecastExamples } from "./forecast-examples";
import { UiKitPage } from "./ui-kit-page";

export function ForecastScreen() {
	return (
		<UiKitPage
			title="Forecast"
			description="A forecast on sale, while its hour runs and when it is over. Invented data."
		>
			<ForecastExamples />
		</UiKitPage>
	);
}
