import { FormControlExamples } from "./form-control-examples";
import { UiKitPage } from "./ui-kit-page";

function FormControlsScreen() {
	return (
		<UiKitPage
			title="Form controls"
			description="Search, filter, choose and set an amount."
		>
			<FormControlExamples />
		</UiKitPage>
	);
}

export { FormControlsScreen };
