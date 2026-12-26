import { ApplicationExamples } from "./application-examples";
import { UiKitPage } from "./ui-kit-page";
export function ApplicationScreen() {
	return (
		<UiKitPage
			title="Application"
			description="Try the header and the navigation with sample data."
		>
			<ApplicationExamples />
		</UiKitPage>
	);
}
