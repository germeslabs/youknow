import { BanknotesExamples } from "./banknotes-examples";
import { UiKitPage } from "./ui-kit-page";

function BanknotesScreen() {
	return (
		<UiKitPage
			title="Banknotes"
			description="Follow a forecast from sealed paper to settlement."
		>
			<BanknotesExamples />
		</UiKitPage>
	);
}

export { BanknotesScreen };
