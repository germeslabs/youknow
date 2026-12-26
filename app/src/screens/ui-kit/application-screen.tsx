import { ApplicationExamples } from "./application-examples";
import { UiKitPage } from "./ui-kit-page";
export function ApplicationScreen() {
	return (
		<UiKitPage
			title="Application"
			description="Try the navigation and wallet with sample data."
		>
			<ApplicationExamples />
		</UiKitPage>
	);
}
