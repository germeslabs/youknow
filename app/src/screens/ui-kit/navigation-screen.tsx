import { NavigationExamples } from "./navigation-examples";
import { UiKitPage } from "./ui-kit-page";

function NavigationScreen() {
	return (
		<UiKitPage
			title="Navigation"
			description="Move between pages, tabs and steps."
		>
			<NavigationExamples />
		</UiKitPage>
	);
}

export { NavigationScreen };
