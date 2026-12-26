import type { Metadata } from "next";
import { FeedbackScreen } from "#/screens/ui-kit/feedback-screen";

export const metadata: Metadata = { title: "Feedback · YouKnow UI Kit" };

export default function FeedbackPage() {
	return <FeedbackScreen />;
}
