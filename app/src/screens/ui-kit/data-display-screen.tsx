import { DataDisplayExamples } from "./data-display-examples";
import { UiKitPage } from "./ui-kit-page";

function DataDisplayScreen() {
	return (
		<UiKitPage
			title="Data display"
			description="Lists, tables, figures and charts."
		>
			<DataDisplayExamples />
		</UiKitPage>
	);
}

export { DataDisplayScreen };
