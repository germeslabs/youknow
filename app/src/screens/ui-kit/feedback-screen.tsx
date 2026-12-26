import { FeedbackExamples } from "./feedback-examples";
import { UiKitPage } from "./ui-kit-page";

function FeedbackScreen() {
	return (
		<UiKitPage
			title="Feedback"
			description="Say what happened and what to do next."
		>
			<FeedbackExamples />
		</UiKitPage>
	);
}

export { FeedbackScreen };
